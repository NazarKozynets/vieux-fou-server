import type { Product } from '../domain/product';

const sampleComposition =
  'Демонстрационный образец. Точный состав и рекомендации по уходу будут указаны после утверждения материалов.';

export const products: Product[] = [
  {
    id: 'vf-tee-01',
    slug: 'le-fou-tee',
    name: 'Le Fou Tee',
    category: 'tees',
    price: 1800,
    color: 'Noir / чёрный',
    colorHex: '#20201f',
    image: '/images/clo/tee-noir-front.webp',
    images: ['/images/clo/tee-noir-front.webp', '/images/clo/tee-noir-back.webp'],
    tag: 'ÉTUDE 01',
    description:
      'Чёрная футболка с лаконичной монограммой спереди и надписью VIEUX FOU на спине. Чёткий силуэт и один узнаваемый знак.',
    composition: sampleComposition,
    fit: 'Прилегающий прямой силуэт. Изображения показывают авторский образец; финальные мерки будут уточнены.',
    sizes: ['XS', 'S', 'M', 'L', 'XL'],
  },
  {
    id: 'vf-tee-02',
    slug: 'le-fou-tee-blanc',
    name: 'Le Fou Tee Blanc',
    category: 'tees',
    price: 1800,
    color: 'Blanc / белый',
    colorHex: '#eeede7',
    image: '/images/clo/tee-blanc-front.webp',
    images: ['/images/clo/tee-blanc-front.webp', '/images/clo/tee-blanc-back.webp'],
    tag: 'ÉTUDE 02',
    description:
      'Белая футболка с маленькой чёрной монограммой и подписью на спине. Светлая сторона той же идеи — ничего лишнего.',
    composition: sampleComposition,
    fit: 'Прилегающий прямой силуэт. Выбирайте привычный размер; мерки образца предварительные.',
    sizes: ['XS', 'S', 'M', 'L', 'XL'],
  },
  {
    id: 'vf-knit-01',
    slug: 'maille-ligne',
    name: 'Maille Ligne',
    category: 'knit',
    price: 3900,
    color: 'Écru / Bordeaux',
    colorHex: '#63333b',
    image: '/images/clo/maille-ligne-front.webp',
    images: ['/images/clo/maille-ligne-front.webp', '/images/clo/maille-ligne-back.webp'],
    tag: 'PIÈCE SIGNATURE',
    description:
      'Молочный свитер с бордовым кантом. Крупная монограмма смещена к краю, а на спине — имя Vieux Fou. Спокойная вещь с собственным почерком.',
    composition: sampleComposition,
    fit: 'Свободный силуэт со спущенным плечом и широкими рукавами. Мерки демонстрационные.',
    sizes: ['S', 'M', 'L', 'XL'],
  },
  {
    id: 'vf-knit-02',
    slug: 'maille-monogramme',
    name: 'Maille Monogramme',
    category: 'knit',
    price: 4200,
    color: 'Ivoire / Bordeaux',
    colorHex: '#ece8d5',
    image: '/images/clo/maille-monogram-front.webp',
    images: ['/images/clo/maille-monogram-front.webp', '/images/clo/maille-monogram-back.webp'],
    tag: 'ÉTUDE 04',
    description:
      'Мягкий молочный тон, тонкая бордовая линия и монограмма в центре. Исследование пропорций, в котором всё держится на деталях.',
    composition: sampleComposition,
    fit: 'Расслабленный прямой крой, округлая горловина. Точные размеры будут добавлены после утверждения образца.',
    sizes: ['S', 'M', 'L', 'XL'],
  },
];
