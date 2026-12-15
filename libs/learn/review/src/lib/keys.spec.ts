import { handlesSpace, labelIdsFrom } from './keys';

describe('labelIdsFrom', () => {
  it('reads ids and drops repeats', () => {
    expect(labelIdsFrom('2,5,2')).toEqual([2, 5]);
  });

  it('ignores anything else', () => {
    expect(labelIdsFrom(null)).toEqual([]);
    expect(labelIdsFrom('0,2')).toEqual([]);
    expect(labelIdsFrom('2;5')).toEqual([]);
  });
});

describe('handlesSpace', () => {
  it('leaves Space to buttons, links and summaries', () => {
    const link = document.createElement('a');
    link.href = '/';
    expect(handlesSpace(document.createElement('button'))).toBe(true);
    expect(handlesSpace(link)).toBe(true);
    expect(handlesSpace(document.createElement('summary'))).toBe(true);
  });

  it('keeps Space for the page elsewhere', () => {
    // A link without an address is not focusable and does nothing with Space
    expect(handlesSpace(document.createElement('a'))).toBe(false);
    expect(handlesSpace(document.createElement('div'))).toBe(false);
    expect(handlesSpace(document.body)).toBe(false);
    expect(handlesSpace(null)).toBe(false);
  });
});
