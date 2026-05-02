import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('search_items')
export class SearchItem {
  @PrimaryColumn()
  id: string;

  @Column()
  title: string;

  @Column()
  type: string;

  @Column('text', { array: true })
  keywords: string[];

  @Column()
  category: string;

  @Column({ default: 0 })
  priority: number;

  @Column()
  route: string;
}
