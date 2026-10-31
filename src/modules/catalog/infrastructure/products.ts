import type { Product } from '../domain/product';

const sampleComposition =
  'Демонстрационный образец. Точный состав и рекомендации по уходу будут указаны после утверждения материалов.';

export const products: Product[] = [
  {
    id: 'vf-tee-01',
    slug: 'le-fou-tee',
    name: 'Чёрная футболка',
    category: 'tees',
    price: 1800,
    color: 'Чёрный',
    colorHex: '#20201f',
    image: '/images/clo/tee-noir-front.webp',
    images: ['/images/clo/tee-noir-front.webp', '/images/clo/tee-noir-back.webp'],
    description:
      'Футболка с логотипом спереди и надписью Vieux Fou на спине.',
    composition: sampleComposition,
    fit: 'Прилегающий прямой силуэт. Изображения показывают авторский образец; финальные мерки будут уточнены.',
    sizes: ['XS', 'S', 'M', 'L', 'XL'],
  },
  {
    id: 'vf-tee-02',
    slug: 'le-fou-tee-blanc',
    name: 'Белая футболка',
    category: 'tees',
    price: 1800,
    color: 'Белый',
    colorHex: '#eeede7',
    image: '/images/clo/tee-blanc-front.webp',
    images: ['/images/clo/tee-blanc-front.webp', '/images/clo/tee-blanc-back.webp'],
    description:
      'Белая футболка с чёрным логотипом спереди и надписью на спине.',
    composition: sampleComposition,
    fit: 'Прилегающий прямой силуэт. Выбирайте привычный размер; мерки образца предварительные.',
    sizes: ['XS', 'S', 'M', 'L', 'XL'],
  },
  {
    id: 'vf-knit-01',
    slug: 'maille-ligne',
    name: 'Свитер с кантом',
    category: 'knit',
    price: 3900,
    color: 'Молочный / бордовый',
    colorHex: '#63333b',
    image: '/images/clo/maille-ligne-front.webp',
    images: ['/images/clo/maille-ligne-front.webp', '/images/clo/maille-ligne-back.webp'],
    description:
      'Молочный свитер с бордовым кантом на воротнике, рукавах и по низу. Логотип спереди, надпись на спине.',
    composition: sampleComposition,
    fit: 'Свободный силуэт со спущенным плечом и широкими рукавами. Мерки демонстрационные.',
    sizes: ['S', 'M', 'L', 'XL'],
  },
  {
    id: 'vf-knit-02',
    slug: 'maille-monogramme',
    name: 'Свитер с логотипом',
    category: 'knit',
    price: 4200,
    color: 'Молочный / бордовый',
    colorHex: '#ece8d5',
    image: '/images/clo/maille-monogram-front.webp',
    images: ['/images/clo/maille-monogram-front.webp', '/images/clo/maille-monogram-back.webp'],
    description:
      'Свитер прямого кроя с круглой горловиной и бордовым логотипом по центру.',
    composition: sampleComposition,
    fit: 'Расслабленный прямой крой, округлая горловина. Точные размеры будут добавлены после утверждения образца.',
    sizes: ['S', 'M', 'L', 'XL'],
  },
];
