// The guest room list. Loaded into the database on the first start only;
// after that, rooms are managed in Admin > Rooms.
// vip: allotted by staff only, never offered on the public page (Raigarh and Sinhagarh: Brig & above).

export const LOCATIONS = [
  { name: "MARATHA Offrs' Mess", prefix: 'MOM' },
  { name: 'DOMI', prefix: 'DOM' },
];

const V = (name) => ({ name, vip: true });

const LIST = {
  "MARATHA Offrs' Mess": [
    V('Raigarh'), V('Sinhagarh'),
    'Vishalgarh', 'Pratapgarh', 'Purandar', 'Panhala', 'Ajinkyatara', 'Torna (Pet Room Earmarked)',
    'Sindhudurg', 'Suvarnadurg', 'Vijaydurg', 'Murd Janjira',
  ],
  DOMI: ['Rizang La', 'Zoji La', 'Tololing', 'Hilli (Single Room)'],
};

export const SEED_ROOMS = LOCATIONS.flatMap(({ name: location, prefix }) =>
  LIST[location].map((r, i) => ({
    code: `${prefix}-${String(i + 1).padStart(2, '0')}`,
    name: typeof r === 'string' ? r : r.name,
    vip: typeof r === 'string' ? false : r.vip,
    location,
    order: i + 1,
  })),
);
