import { describe, expect, it } from 'vitest';
import { exportName, isAnswered, type Report } from './model';

const report = (header: Partial<Report['header']>, fileName = 'דוח מקור.pdf') =>
  ({ fileName, header: { auditType: '', projectNumber: '', projectName: '', reportNumber: '', auditDate: '', ...header } }) as Report;

describe('exportName', () => {
  it('uses the report and project numbers', () => {
    expect(exportName(report({ reportNumber: '777', projectNumber: 'PR00123456' }))).toBe('מענה 777 PR00123456.pdf');
  });
  it('falls back to the project name and then to the uploaded file', () => {
    expect(exportName(report({ projectName: 'רחוב האלון' }))).toBe('מענה רחוב האלון.pdf');
    expect(exportName(report({}))).toBe('מענה דוח מקור.pdf');
  });
  it('drops characters that a file name cannot have', () => {
    expect(exportName(report({ reportNumber: '12/2030' }))).toBe('מענה 12-2030.pdf');
  });
});

describe('isAnswered', () => {
  it('counts a status, a note or a photo, but not blanks', () => {
    expect(isAnswered(undefined)).toBe(false);
    expect(isAnswered({ note: '  ', photos: [] })).toBe(false);
    expect(isAnswered({ note: 'בוצע', photos: [] })).toBe(true);
    expect(isAnswered({ note: '', photos: [], status: 'done' })).toBe(true);
  });
});
