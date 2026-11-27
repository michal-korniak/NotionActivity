import type { ActivityDay } from '../../types/activity';
import { NotionClient, NotionError, type NotionPage, type NotionPropertyValue } from './notionClient';

// Property names of the Aktywność database in Notion.
export const ACTIVITY_PROPERTIES = { date: 'Data', steps: 'Kroki', calories: 'Kalorie', device: 'Urządzenie', note: 'Dodatkowe informacje' } as const;

export interface ActivityImport {
  title: string;
  days: ActivityDay[];
  fetchedAt: string;
}

function text(value: NotionPropertyValue | undefined): string | null {
  if (!value) return null;
  const parts = value.type === 'rich_text' ? value.rich_text : value.type === 'title' ? value.title : null;
  if (Array.isArray(parts)) return (parts as { plain_text: string }[]).map((p) => p.plain_text).join('').trim() || null;
  if (value.type === 'select') return (value.select as { name: string } | null)?.name ?? null;
  return null;
}

function number(value: NotionPropertyValue | undefined): number | null {
  return value?.type === 'number' && typeof value.number === 'number' ? value.number : null;
}

function date(value: NotionPropertyValue | undefined): string | null {
  return value?.type === 'date' ? ((value.date as { start: string } | null)?.start?.slice(0, 10) ?? null) : null;
}

function toDay(page: NotionPage): ActivityDay | null {
  const p = page.properties;
  const day = date(p[ACTIVITY_PROPERTIES.date]);
  const steps = number(p[ACTIVITY_PROPERTIES.steps]);
  if (!day || steps == null) return null;
  return { date: day, steps, calories: number(p[ACTIVITY_PROPERTIES.calories]), device: text(p[ACTIVITY_PROPERTIES.device]), note: text(p[ACTIVITY_PROPERTIES.note]), url: page.url };
}

export async function importActivity(token: string, databaseId: string, onProgress: (message: string) => void): Promise<ActivityImport> {
  const client = new NotionClient(token);
  onProgress('Connecting…');
  const { title, dataSourceId } = await client.retrieveDatabase(databaseId);
  const schema = await client.retrieveDataSourceSchema(dataSourceId);
  const missing = [ACTIVITY_PROPERTIES.date, ACTIVITY_PROPERTIES.steps].filter((name) => !schema[name]);
  if (missing.length) throw new NotionError(400, 'missing_property', `The database "${title}" has no ${missing.map((m) => `"${m}"`).join(' or ')} property. Is it the Aktywność database?`);
  const propertyIds = Object.values(ACTIVITY_PROPERTIES).map((name) => schema[name]?.id).filter((id): id is string => Boolean(id));
  const pages = await client.queryAllPages(dataSourceId, (loaded) => onProgress(`Loading… ${loaded} days`), { onlyProperties: propertyIds, sorts: [{ property: ACTIVITY_PROPERTIES.date, direction: 'ascending' }] });
  const days = pages.map((page) => toDay(page)).filter((d): d is ActivityDay => d !== null).sort((a, b) => a.date.localeCompare(b.date));
  return { title, days, fetchedAt: new Date().toISOString() };
}
