import { describe, it, expect } from 'vitest';
import { parseExpr as P, mul, div, add, inv, equals, toText, isOne, toExpr, toLatex, ONE, sym, neg } from '../src/model/algebra';

describe('algebra', () => {
  it('cancels a factor hidden inside an expanded polynomial', () => {
    const a = P('1 - G3*G4*H3*H4');
    const b = P('1 + G2*H1');
    const expanded = P('1 + G2*H1 - G3*G4*H3*H4 - G2*H1*G3*G4*H3*H4');
    expect(toText(div(a, expanded))).toBe(toText(inv(b)));
    expect(toText(div(expanded, a))).toBe(toText(b));
  });

  it('cancels G·(1/G)', () => {
    expect(isOne(mul(P('G1'), inv(P('G1'))))).toBe(true);
  });
  it('closed loop G/(1+GH)', () => {
    const G = sym('G'), H = sym('H');
    const cl = div(G, add(ONE, mul(G, H)));
    expect(toText(cl)).toBe('G/(1 + GH)');
    const pos = div(G, add(ONE, neg(mul(G, H))));
    expect(toText(pos)).toBe('G/(1 − GH)');
  });
  it('nested loops simplify', () => {
    const G1 = sym('G1'), G2 = sym('G2'), H1 = sym('H1'), H2 = sym('H2');
    const inner = div(G2, add(ONE, mul(G2, H2)));
    const fwd = mul(G1, inner);
    const outer = div(fwd, add(ONE, mul(fwd, H1)));
    expect(toText(outer)).toBe('G1G2/(1 + G2H2 + G1G2H1)');
  });
  it('series of loops keeps product denominator', () => {
    const a = P('G1/(1+G1H1)'), b = P('G2/(1+G2H2)');
    expect(toText(mul(a, b))).toBe('G1G2/((1 + G1H1)(1 + G2H2))');
  });
  it('parallel', () => {
    expect(toText(add(P('G1'), neg(P('G2'))))).toBe('G1 − G2');
    expect(toText(add(neg(P('G1')), neg(P('G2'))))).toBe('−G1 − G2');
  });
  it('equals and round trip', () => {
    const r = P('G1G2/((1+G1H1)(1+G2H2))');
    expect(equals(r, P(toExpr(r)))).toBe(true);
    expect(equals(P('(G1+G2)(G1-G2)'), P('G1^2-G2^2'))).toBe(true);
    expect(equals(P('G1'), P('G2'))).toBe(false);
    expect(toLatex(P('G1/(1+G1H1)'))).toBe('\\dfrac{G_{1}}{1 + G_{1}H_{1}}');
  });
  it('parses fractions and decimals', () => {
    expect(toText(P('0.5G'))).toBe('G/2');
    expect(toText(P('1/G'))).toBe('1/G');
    expect(toText(P('-1'))).toBe('−1');
  });
});
