/**
 * Landing-page photography, hot-linked from Unsplash (free to use under the
 * Unsplash License). Swap ids for your own shots any time; `Photo` falls back
 * to a branded gradient if an image fails to load.
 */
export const unsplash = (id: string, w = 1200, h?: number) =>
  `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&q=75&w=${w}${h ? `&h=${h}` : ''}`;

export const PHOTOS = {
  groupStudy: { id: '1686624386665-4cd01b96d0f6', alt: 'College students studying together at a table, writing notes' },
  classroomGirls: { id: '1692269725911-87697c558be1', alt: 'Two schoolgirls in uniform reading at their desk in a classroom' },
  collegePair: { id: '1637589316488-6d4c41b335cd', alt: 'Two college students looking at a book together' },
  chalkboard: { id: '1635372722656-389f87a941b7', alt: 'Chalkboard covered in handwritten mathematical formulas' },
  breadboard: { id: '1517420704952-d9f39e95b43e', alt: 'Electronics breadboard with wires and a multimeter on a lab bench' },
  headphones: { id: '1513258496099-48168024aec0', alt: 'Student wearing headphones, studying at a laptop' },
  classroom: { id: '1572847748080-bac263fae977', alt: 'Students standing in a bright Indian school classroom' },
  kidsBooks: { id: '1623303366639-0e330d7c3d9f', alt: 'Young students holding books and smiling' },
} as const;

export type PhotoKey = keyof typeof PHOTOS;
