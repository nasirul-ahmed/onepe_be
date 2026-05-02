export interface ISearchItem {
  id: string;
  title: string;
  type: 'service' | 'bill' | 'offer';
  keywords: string[];
  category: string;
  priority: number;
  route: string;
}
