/** Common ways people name a field, with the Hindi used in messages. Any other name is kept as typed. */
export const FIELD_NAMES: Record<string, string> = {
  'Roadside field': 'सड़क वाला खेत',
  'Field near the well': 'कुएँ वाला खेत',
  'Field near the river': 'नदी वाला खेत',
  'Field near the house': 'घर के पास वाला खेत',
  'Field near the temple': 'मंदिर वाला खेत',
  'Big field': 'बड़ा खेत',
  'Small field': 'छोटा खेत',
};

export const fieldNameInHindi = (name: string) => FIELD_NAMES[name] ?? name;
