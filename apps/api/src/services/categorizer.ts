import { Category } from '@civicpulse/types';

export interface CategorizationInput {
  description: string;
  title?: string;
  imageClasses?: string[];
  selectedCategory?: Category;
}

export interface CategorizationResult {
  category: Category;
  subType: string;
  confidence: number;
  needsManualCategory: boolean;
  matchedKeywords: string[];
}

/**
 * Pluggable categorizer interface (architecture.md §5.2).
 * Allows swapping in an LLM / zero-shot classifier later.
 */
export interface ICategorizer {
  categorize(input: CategorizationInput): Promise<CategorizationResult>;
}

interface KeywordRule {
  category: Category;
  subType: string;
  keywords: string[];
  weight: number;
}

// Multilingual dictionary: English, Hindi (Devanagari + translit), Marathi (Devanagari + translit)
const KEYWORD_RULES: KeywordRule[] = [
  {
    category: Category.WATER_SUPPLY,
    subType: 'PIPE_BURST',
    keywords: [
      'pipe burst',
      'burst pipe',
      'main burst',
      'water gushing',
      'पाइप फट',
      'पाइप फुट',
      'पाणी उडत',
      'नळ फुटला',
    ],
    weight: 1.0,
  },
  {
    category: Category.WATER_SUPPLY,
    subType: 'PIPE_LEAK',
    keywords: [
      'water leak',
      'leakage',
      'leaking pipe',
      'pipe leak',
      'dripping pipe',
      'no water',
      'dirty water',
      'contaminated water',
      'पानी लीक',
      'पाणी गळती',
      'नळ लीक',
      'पाणी नाही',
      'गंदा पानी',
      'गढूळ पाणी',
      'pani leak',
      'galti',
    ],
    weight: 0.9,
  },
  {
    category: Category.WATER_SUPPLY,
    subType: 'WATERLOGGING',
    keywords: [
      'waterlogging',
      'water logging',
      'flooded',
      'flooding',
      'standing water',
      'stagnant water',
      'drain overflow',
      'जलभराव',
      'पानी भरा',
      'पाणी साचले',
      'पाणी तुंबले',
      'pani bhara',
    ],
    weight: 0.85,
  },
  {
    category: Category.ROADS_PWD,
    subType: 'OPEN_MANHOLE',
    keywords: [
      'open manhole',
      'missing lid',
      'manhole cover',
      'gutter open',
      'खुला मैनहोल',
      'उघडे मॅनहोल',
      'गटर खुला',
      'manhole',
    ],
    weight: 1.0,
  },
  {
    category: Category.ROADS_PWD,
    subType: 'POTHOLE',
    keywords: [
      'pothole',
      'pot hole',
      'crater',
      'road pit',
      'गड्ढा',
      'खड्डा',
      'सड़क में गड्ढा',
      'रस्त्यावर खड्डा',
      'gaddha',
      'khadda',
    ],
    weight: 0.95,
  },
  {
    category: Category.ROADS_PWD,
    subType: 'ROAD_DAMAGE',
    keywords: [
      'broken road',
      'road damage',
      'cracked road',
      'footpath',
      'pavement',
      'speed breaker',
      'टूटी सड़क',
      'खराब रस्ता',
      'फुटपाथ',
      'sadak',
      'rasta',
    ],
    weight: 0.8,
  },
  {
    category: Category.SANITATION,
    subType: 'GARBAGE_OVERFLOW',
    keywords: [
      'garbage',
      'trash',
      'waste',
      'dustbin',
      'dump',
      'litter',
      'overflowing bin',
      'sewage smell',
      'dead animal',
      'कचरा',
      'कूड़ा',
      'घाण',
      'कचरा पेटी',
      'kachra',
      'kuda',
      'swachh',
    ],
    weight: 0.9,
  },
  {
    category: Category.ELECTRICAL,
    subType: 'SPARKING_POLE',
    keywords: [
      'sparking',
      'short circuit',
      'live wire',
      'electric shock',
      'fallen wire',
      'cable hanging',
      'स्पार्किंग',
      'तार लटक',
      'करंट',
      'वीज तार',
      'tar tuti',
    ],
    weight: 1.0,
  },
  {
    category: Category.ELECTRICAL,
    subType: 'BROKEN_STREETLIGHT',
    keywords: [
      'streetlight',
      'street light',
      'lamp post',
      'dark road',
      'light not working',
      'bulb fused',
      'flickering light',
      'स्ट्रीट लाइट',
      'बत्ती बंद',
      'दिवा बंद',
      'अंधेरा',
      'अंधार',
      'batti',
    ],
    weight: 0.9,
  },
];

const IMAGE_CLASS_MAP: Record<string, { category: Category; subType: string; confidence: number }> = {
  pothole: { category: Category.ROADS_PWD, subType: 'POTHOLE', confidence: 0.9 },
  open_manhole: { category: Category.ROADS_PWD, subType: 'OPEN_MANHOLE', confidence: 0.92 },
  garbage_overflow: { category: Category.SANITATION, subType: 'GARBAGE_OVERFLOW', confidence: 0.88 },
  garbage: { category: Category.SANITATION, subType: 'GARBAGE_OVERFLOW', confidence: 0.85 },
  waterlogging: { category: Category.WATER_SUPPLY, subType: 'WATERLOGGING', confidence: 0.86 },
  broken_streetlight: {
    category: Category.ELECTRICAL,
    subType: 'BROKEN_STREETLIGHT',
    confidence: 0.84,
  },
};

export class RuleBasedCategorizer implements ICategorizer {
  async categorize(input: CategorizationInput): Promise<CategorizationResult> {
    const text = `${input.title ?? ''} ${input.description}`.toLowerCase();
    const matchedKeywords: string[] = [];

    let bestScore = 0;
    let bestCategory: Category = input.selectedCategory ?? Category.ROADS_PWD;
    let bestSubType = 'OTHER';

    // 1. Check AI / image model classes first
    if (input.imageClasses && input.imageClasses.length > 0) {
      for (const cls of input.imageClasses) {
        const mapped = IMAGE_CLASS_MAP[cls.toLowerCase()];
        if (mapped && mapped.confidence > bestScore) {
          bestScore = mapped.confidence;
          bestCategory = mapped.category;
          bestSubType = mapped.subType;
          matchedKeywords.push(`image:${cls}`);
        }
      }
    }

    // 2. Multilingual keyword matching
    for (const rule of KEYWORD_RULES) {
      const hits = rule.keywords.filter((kw) => text.includes(kw.toLowerCase()));
      if (hits.length > 0) {
        const score = Math.min(0.95, 0.65 + (hits.length - 1) * 0.1) * rule.weight;
        if (score > bestScore) {
          bestScore = score;
          bestCategory = rule.category;
          bestSubType = rule.subType;
        }
        matchedKeywords.push(...hits);
      }
    }

    // 3. Respect explicit citizen/staff selection when keyword confidence is weak
    if (input.selectedCategory && bestScore < 0.65) {
      bestCategory = input.selectedCategory;
      bestScore = Math.max(bestScore, 0.72);
      if (bestSubType === 'OTHER') {
        bestSubType = defaultSubTypeForCategory(bestCategory);
      }
    } else if (bestScore === 0) {
      // No keyword hit & no selected category → flag for manual review
      return {
        category: bestCategory,
        subType: 'OTHER',
        confidence: 0.35,
        needsManualCategory: true,
        matchedKeywords: [],
      };
    }

    const confidence = Number(bestScore.toFixed(2));
    return {
      category: bestCategory,
      subType: bestSubType,
      confidence,
      needsManualCategory: confidence < 0.6,
      matchedKeywords: Array.from(new Set(matchedKeywords)),
    };
  }
}

export function defaultSubTypeForCategory(category: Category): string {
  switch (category) {
    case Category.ROADS_PWD:
      return 'POTHOLE';
    case Category.SANITATION:
      return 'GARBAGE_OVERFLOW';
    case Category.ELECTRICAL:
      return 'BROKEN_STREETLIGHT';
    case Category.WATER_SUPPLY:
      return 'PIPE_LEAK';
  }
}

export const defaultCategorizer: ICategorizer = new RuleBasedCategorizer();
