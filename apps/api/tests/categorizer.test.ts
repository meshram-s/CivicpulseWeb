import { describe, expect, it } from 'vitest';
import { Category } from '@civicpulse/types';
import { RuleBasedCategorizer } from '../src/services/categorizer';

describe('Multilingual Categorizer', () => {
  const categorizer = new RuleBasedCategorizer();

  it('detects English keywords accurately', async () => {
    const res = await categorizer.categorize({ description: 'Huge pothole damaging cars' });
    expect(res.category).toBe(Category.ROADS_PWD);
    expect(res.subType).toBe('POTHOLE');
    expect(res.needsManualCategory).toBe(false);
  });

  it('detects Hindi and Marathi keywords', async () => {
    const hi = await categorizer.categorize({ description: 'सड़क पर कचरा भरा हुआ है' });
    expect(hi.category).toBe(Category.SANITATION);

    const mr = await categorizer.categorize({ description: 'पाणी गळती होत आहे रस्त्यावर' });
    expect(mr.category).toBe(Category.WATER_SUPPLY);
  });

  it('uses AI image class hints', async () => {
    const res = await categorizer.categorize({
      description: 'Detected frame issue',
      imageClasses: ['waterlogging'],
    });
    expect(res.category).toBe(Category.WATER_SUPPLY);
    expect(res.subType).toBe('WATERLOGGING');
  });

  it('flags uncertain text for manual review', async () => {
    const res = await categorizer.categorize({ description: 'Something looks odd here' });
    expect(res.needsManualCategory).toBe(true);
    expect(res.confidence).toBeLessThan(0.6);
  });
});
