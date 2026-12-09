/**
 * Photo library topics. Each has an Unsplash search and the words that link
 * a business (industry, description, services) to it. Pure, unit-tested.
 */

export interface PhotoTopic { id: string; query: string; words: string[] }

export const PHOTO_TOPICS: PhotoTopic[] = [
  { id: 'coffee', query: 'coffee shop latte', words: ['coffee', 'cafe', 'café', 'espresso', 'roast', 'barista', 'buna'] },
  { id: 'restaurant', query: 'restaurant food plating', words: ['restaurant', 'food', 'dining', 'chef', 'kitchen', 'catering', 'menu', 'grill'] },
  { id: 'bakery', query: 'bakery pastry bread', words: ['bakery', 'cake', 'pastry', 'bread', 'dessert', 'sweet'] },
  { id: 'beauty', query: 'beauty salon spa', words: ['beauty', 'salon', 'spa', 'hair', 'nail', 'makeup', 'skin', 'cosmetic', 'barber'] },
  { id: 'fitness', query: 'fitness gym workout', words: ['fitness', 'gym', 'yoga', 'sport', 'training', 'coach', 'workout', 'pilates'] },
  { id: 'health', query: 'medical clinic doctor', words: ['health', 'clinic', 'medical', 'doctor', 'dental', 'dentist', 'hospital', 'pharmacy', 'care', 'nurse'] },
  { id: 'education', query: 'students classroom learning', words: ['school', 'education', 'learning', 'course', 'academy', 'training center', 'tutor', 'university', 'kids', 'educational'] },
  { id: 'construction', query: 'construction architecture building', words: ['construction', 'builder', 'architect', 'architecture', 'renovation', 'engineering', 'contractor', 'interior'] },
  { id: 'real-estate', query: 'modern house interior', words: ['real estate', 'property', 'apartment', 'home', 'house', 'realtor', 'rent'] },
  { id: 'travel', query: 'travel landscape adventure', words: ['travel', 'tour', 'hotel', 'trip', 'safari', 'tourism', 'resort', 'lodge', 'adventure'] },
  { id: 'ethiopia', query: 'ethiopia', words: ['ethiopia', 'ethiopian', 'addis', 'habesha', 'africa', 'african'] },
  { id: 'agriculture', query: 'farm agriculture harvest', words: ['farm', 'agriculture', 'organic', 'harvest', 'garden', 'plant', 'flower', 'florist'] },
  { id: 'fashion', query: 'fashion model clothing', words: ['fashion', 'clothing', 'boutique', 'apparel', 'designer', 'tailor', 'jewelry', 'shoes'] },
  { id: 'wedding', query: 'wedding event celebration', words: ['wedding', 'event', 'party', 'celebration', 'bride', 'planner'] },
  { id: 'photography', query: 'photographer camera studio', words: ['photo', 'photography', 'video', 'film', 'studio', 'videographer', 'media production'] },
  { id: 'technology', query: 'technology laptop workspace', words: ['software', 'tech', 'technology', 'app', 'it ', 'digital', 'saas', 'startup', 'developer', 'web'] },
  { id: 'marketing', query: 'creative team agency', words: ['agency', 'marketing', 'creative', 'branding', 'social media', 'advertising', 'design studio'] },
  { id: 'finance', query: 'business finance meeting', words: ['finance', 'accounting', 'bank', 'insurance', 'consulting', 'consultant', 'law', 'legal', 'lawyer', 'investment'] },
  { id: 'nonprofit', query: 'community volunteers charity', words: ['charity', 'nonprofit', 'non-profit', 'ngo', 'church', 'community', 'volunteer', 'foundation', 'ministry'] },
  { id: 'automotive', query: 'car garage mechanic', words: ['car', 'auto', 'garage', 'mechanic', 'vehicle', 'transport', 'logistics', 'delivery'] },
  { id: 'cleaning', query: 'clean home service', words: ['cleaning', 'cleaner', 'laundry', 'plumbing', 'repair', 'handyman', 'maintenance'] },
  { id: 'office', query: 'modern office team', words: ['office', 'business', 'company', 'corporate', 'service', 'services'] },
  { id: 'people', query: 'happy people portrait smiling', words: [] },
  { id: 'colourful', query: 'colorful abstract', words: [] },
  { id: 'nature', query: 'nature landscape light', words: ['nature', 'eco', 'environment', 'outdoor', 'water', 'energy', 'solar'] },
];

/** Topics for a business, best first, always ending with general ones. */
export function topicsFor(text: string): string[] {
  const t = ` ${text.toLowerCase()} `;
  const scored = PHOTO_TOPICS
    .map((topic) => ({ id: topic.id, score: topic.words.reduce((n, w) => n + (t.includes(w) ? (w.length > 5 ? 2 : 1) : 0), 0) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.id);
  const general = ['office', 'people', 'colourful', 'nature'];
  return [...new Set([...scored.slice(0, 3), ...general])];
}

/** Ranking for the library: popular photos first, a little bonus for colourful ones. */
export function photoScore(likes: number, color?: string | null): number {
  let sat = 0;
  if (color && /^#[0-9a-f]{6}$/i.test(color)) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
    sat = max === min ? 0 : l > 0.5 ? (max - min) / (2 - max - min) : (max - min) / (max + min);
  }
  return Math.log10(Math.max(1, likes) + 1) * (1 + sat * 0.4);
}
