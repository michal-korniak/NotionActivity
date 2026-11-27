export interface ActivityDay {
  date: string;
  steps: number;
  calories: number | null;
  device: string | null;
  note: string | null;
  url: string;
}

export interface DailyMinimum {
  steps: number;
  calories: number;
}
