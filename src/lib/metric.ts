import type { ActivityDay, DailyMinimum } from '../types/activity';

export type Metric = 'steps' | 'calories';

export interface MetricInfo {
  key: Metric;
  label: string;
  unit: string;
  bucket: number;
  value: (day: ActivityDay) => number;
  minimum: (minimum: DailyMinimum) => number;
}

export const METRICS: Record<Metric, MetricInfo> = {
  steps: { key: 'steps', label: 'Steps', unit: 'steps', bucket: 2000, value: (d) => d.steps, minimum: (m) => m.steps },
  calories: { key: 'calories', label: 'Calories', unit: 'kcal', bucket: 100, value: (d) => d.calories ?? 0, minimum: (m) => m.calories },
};

// Days without a calorie value would read as zero, so they are left out of every calorie statistic.
export function daysWithMetric(days: ActivityDay[], metric: Metric): ActivityDay[] {
  return metric === 'calories' ? days.filter((d) => d.calories != null) : days;
}
