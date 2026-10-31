export type Category = 'tees' | 'sweats' | 'denim' | 'outerwear' | 'knit';
export type Size = 'XS' | 'S' | 'M' | 'L' | 'XL';

export interface Product {
  id: string;
  slug: string;
  name: string;
  category: Category;
  price: number;
  color: string;
  colorHex: string;
  image: string;
  images?: string[];
  description: string;
  composition: string;
  fit: string;
  sizes: Size[];
  tag?: string;
}
