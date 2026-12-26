// Bigha sizes are demo values: 12,000 sq ft for Indore is widely quoted, the others are examples.
// The owner sets the real figure for each district. Map positions are approximate.
export const DISTRICTS = [
  { name: 'Indore', acresPerBigha: 0.2755 },
  { name: 'Dewas', acresPerBigha: 0.3444 },
  { name: 'Ujjain', acresPerBigha: 0.4132 },
  { name: 'Dhar', acresPerBigha: 0.287 },
];

type Village = [district: string, name: string, lat: number, lng: number];
export const VILLAGES: Village[] = [
  ['Indore', 'Sanwer', 22.974, 75.827],
  ['Indore', 'Depalpur', 22.851, 75.542],
  ['Indore', 'Hatod', 22.795, 75.738],
  ['Indore', 'Ajnod', 22.921, 75.741],
  ['Indore', 'Kshipra', 22.846, 75.987],
  ['Indore', 'Manglia', 22.809, 75.936],
  ['Indore', 'Barlai', 22.885, 75.946],
  ['Indore', 'Palia', 22.832, 75.811],
  ['Indore', 'Dharampuri', 22.897, 75.843],
  ['Dewas', 'Barotha', 22.892, 76.176],
  ['Dewas', 'Siroliya', 22.954, 76.121],
  ['Ujjain', 'Tajpur', 23.196, 75.861],
  ['Ujjain', 'Narwar', 23.112, 75.912],
  ['Ujjain', 'Panth Piplai', 23.071, 75.807],
  ['Dhar', 'Sagore', 22.634, 75.631],
];
