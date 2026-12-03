import type { ToolHandlerMap } from './context.js';

export const validateHandlers: ToolHandlerMap = {
  'validate.batch_rules': ({ input }) => {
    const records = Array.isArray(input.records) ? input.records : [];
    const rules = (input.rules && typeof input.rules === 'object' ? input.rules : {}) as Record<string, Record<string, any>>;
    const errors: Array<{ index: number; field: string; message: string }> = [];
    let validCount = 0;
    records.forEach((record: any, idx: number) => {
      let ok = true;
      for (const [field, rule] of Object.entries(rules)) {
        const val = record?.[field];
        if (rule.required && (val === undefined || val === null || val === '')) {
          errors.push({ index: idx, field, message: 'Field is required' });
          ok = false;
          continue;
        }
        if (val === undefined || val === null) continue;
        if (typeof rule.min === 'number' && Number(val) < rule.min) {
          errors.push({ index: idx, field, message: `Must be >= ${rule.min}` });
          ok = false;
        }
        if (typeof rule.max === 'number' && Number(val) > rule.max) {
          errors.push({ index: idx, field, message: `Must be <= ${rule.max}` });
          ok = false;
        }
        if (rule.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(val))) {
          errors.push({ index: idx, field, message: 'Invalid email format' });
          ok = false;
        }
        if (rule.iso_date && Number.isNaN(Date.parse(String(val)))) {
          errors.push({ index: idx, field, message: 'Invalid ISO date' });
          ok = false;
        }
        if (Array.isArray(rule.enum) && !rule.enum.includes(val)) {
          errors.push({ index: idx, field, message: `Must be one of: ${rule.enum.join(', ')}` });
          ok = false;
        }
        if (typeof rule.regex === 'string' && !new RegExp(rule.regex).test(String(val))) {
          errors.push({ index: idx, field, message: `Does not match pattern ${rule.regex}` });
          ok = false;
        }
      }
      if (ok) validCount++;
    });
    return { validCount, invalidCount: records.length - validCount, errors };
  },
};
