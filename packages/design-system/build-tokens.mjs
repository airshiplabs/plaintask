#!/usr/bin/env node
// build-tokens.mjs - writes tokens.css, PlaintaskTokens.swift and PlaintaskTokens.kt from tokens.json. tokens.json is
// the only place a token value lives.
// Run after editing tokens.json: node packages/design-system/build-tokens.mjs
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const NATIVE_NUMBER_FAMILIES = ['spacing', 'radius', 'size'];
const CSS_ONLY_FAMILIES = ['shadow', 'relative', 'root', 'breakpoint', 'inset'];
const NATIVE_THEMES = ['light', 'dark'];
const APPLE_TEXT_STYLE_POINTS = { largeTitle: 34, title: 28, title2: 22, title3: 20, body: 17, callout: 16, subheadline: 15, footnote: 13, caption: 12, caption2: 11 };

const valueIn = (tok, theme, first) => (typeof tok.value === 'string' ? tok.value : tok.value[theme] ?? tok.value[first]);

export function renderCss(t) {
  const [first, ...rest] = t.color.themes.map(th => th.id);

  // Colors and shadows carry a value per theme; a missing theme inherits the first.
  const themed = [...t.color.tokens, ...(t.shadow?.tokens ?? [])];
  const vars = (theme, indent) => themed.map(tok => `${indent}--${tok.name}: ${valueIn(tok, theme, first)};`).join('\n');
  const plain = Object.entries(t)
    .filter(([key, fam]) => !['color', 'shadow', 'type'].includes(key) && Array.isArray(fam?.tokens))
    .flatMap(([, fam]) => fam.tokens.map(tok => `  --${tok.name}: ${tok.value};`));
  const fonts = Object.entries(t.type.families).map(([k, v]) => `  --font-${k}: ${v};`);
  // tokens.json gives each type size in px at the default text size. It is written in rem (16px to the rem), so text
  // grows with the reader's text size where the root follows it, such as Dynamic Type on iOS.
  const rootTextSize = parseFloat(t.root.tokens.find(tok => tok.name === 'root-text-size').value);
  const rem = px => `${parseFloat(px) / rootTextSize}rem`;
  const sizes = t.type.groups.flatMap(g => g.styles.map(s => `  --text-${s.name}: ${rem(s.fontSize)};`));
  const styles = t.type.groups.flatMap(g => g.styles.map(s => {
    const decl = [`font-family: var(--font-${s.family ?? g.family})`, `font-size: var(--text-${s.name})`, `line-height: ${s.lineHeight}`, `font-weight: ${s.fontWeight}`];
    if (s.letterSpacing) decl.push(`letter-spacing: ${s.letterSpacing}`);
    return `.${s.name} { ${decl.join('; ')}; }`;
  }));

  return `/* Plaintask — generated from tokens.json by build-tokens.mjs. Do not edit. */
:root, [data-theme="${first}"] {
${vars(first, '  ')}
}
${rest.map(id => `@media (prefers-color-scheme: ${id}) {
  :root:not([data-theme="${first}"]) {
${vars(id, '    ')}
    color-scheme: ${id};
  }
}
[data-theme="${id}"] {
${vars(id, '  ')}
  color-scheme: ${id};
}`).join('\n')}
:root {
${[...plain, ...fonts, ...sizes].join('\n')}
}
${styles.join('\n')}
`;
}

const camelCase = name => name.replace(/-(\w)/g, (_, letter) => letter.toUpperCase());

function rgbAndAlpha(name, value) {
  const [, rgb, alpha = 'ff'] = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(value) ?? [];
  if (!rgb) throw new Error(`colour ${name} is "${value}": the Swift and Kotlin files need #rrggbb or #rrggbbaa`);
  return { rgb: rgb.toLowerCase(), alpha: alpha.toLowerCase() };
}

function pixels(name, value) {
  if (!/^\d+(\.\d+)?px$/.test(value)) throw new Error(`${name} is "${value}": the Swift and Kotlin files need a number of px`);
  return parseFloat(value);
}

function nearestAppleTextStyle(points) {
  const largestFirst = Object.entries(APPLE_TEXT_STYLE_POINTS).sort(([, a], [, b]) => b - a);
  return largestFirst.reduce((best, style) => (Math.abs(style[1] - points) < Math.abs(best[1] - points) ? style : best))[0];
}

function nativeTokens(t) {
  const themes = t.color.themes.map(th => th.id);
  if (themes.join() !== NATIVE_THEMES.join()) throw new Error(`themes are ${themes.join(', ')}: the Swift and Kotlin files hold ${NATIVE_THEMES.join(' and ')} only`);
  const families = Object.keys(t).filter(key => key !== 'color' && Array.isArray(t[key]?.tokens));
  const unsorted = families.filter(key => !NATIVE_NUMBER_FAMILIES.includes(key) && !CSS_ONLY_FAMILIES.includes(key));
  if (unsorted.length > 0) throw new Error(`token family ${unsorted.join(', ')} is in neither NATIVE_NUMBER_FAMILIES nor CSS_ONLY_FAMILIES in build-tokens.mjs`);
  const tokensOf = key => t[key]?.tokens ?? [];
  const native = {
    colours: t.color.tokens.map(tok => ({
      name: camelCase(tok.name),
      light: rgbAndAlpha(tok.name, valueIn(tok, 'light', themes[0])),
      dark: rgbAndAlpha(tok.name, valueIn(tok, 'dark', themes[0])),
    })),
    numbers: NATIVE_NUMBER_FAMILIES.flatMap(tokensOf).map(tok => ({ name: camelCase(tok.name), value: pixels(tok.name, tok.value) })),
    textSizes: t.type.groups.flatMap(g => g.styles).map(s => ({ name: camelCase(`text-${s.name}`), value: pixels(s.name, s.fontSize) })),
    cssOnly: [...CSS_ONLY_FAMILIES.flatMap(tokensOf).map(tok => tok.name), ...Object.keys(t.type.families).map(k => `font-${k}`)],
  };
  const names = [...native.colours, ...native.numbers, ...native.textSizes].map(tok => tok.name);
  const sharedNames = names.filter((name, at) => names.indexOf(name) !== at);
  if (sharedNames.length > 0) throw new Error(`more than one token is ${sharedNames.join(', ')} in camel case: the Swift and Kotlin files need a name for each`);
  return native;
}

export function renderSwift(t) {
  const { colours, numbers, textSizes, cssOnly } = nativeTokens(t);
  const rgba = ({ rgb, alpha }) => `0x${rgb}${alpha}`;
  const lines = [
    ...colours.map(c => `public static let ${c.name} = PlaintaskColor(light: ${rgba(c.light)}, dark: ${rgba(c.dark)})`),
    ...numbers.map(n => `public static let ${n.name}: Double = ${n.value}`),
    ...textSizes.map(s => `public static let ${s.name} = PlaintaskTextSize(points: ${s.value}, scalesWith: .${nearestAppleTextStyle(s.value)})`),
  ];
  const textStyles = Object.keys(APPLE_TEXT_STYLE_POINTS);

  return `// Plaintask — generated from tokens.json by build-tokens.mjs. Do not edit.
// Holds: each colour as 0xRRGGBBAA for light and for dark; spacing, radius and sizes in points; each type size in
// points at the default text size, with the text style it scales with under Dynamic Type.
// CSS only, not in this file: ${cssOnly.join(', ')}.

public struct PlaintaskColor: Equatable, Sendable {
  public let light: UInt32
  public let dark: UInt32
}

public enum PlaintaskTextStyle: Sendable {
  case ${textStyles.join(', ')}
}

public struct PlaintaskTextSize: Equatable, Sendable {
  public let points: Double
  public let scalesWith: PlaintaskTextStyle
}

public enum PlaintaskTokens {
${lines.map(line => `  ${line}`).join('\n')}
}

#if canImport(SwiftUI)
import SwiftUI

extension PlaintaskColor {
  public func color(for scheme: ColorScheme) -> Color {
    let rgba = scheme == .dark ? dark : light
    let channel = { (shift: UInt32) in Double((rgba >> shift) & 0xff) / 255 }
    return Color(.sRGB, red: channel(24), green: channel(16), blue: channel(8), opacity: channel(0))
  }
}

extension PlaintaskTextStyle {
  public var fontTextStyle: Font.TextStyle {
    switch self {
${textStyles.map(style => `    case .${style}: .${style}`).join('\n')}
    }
  }
}

public struct PlaintaskScaledFont: ViewModifier {
  @ScaledMetric private var points: Double

  public init(_ size: PlaintaskTextSize) {
    _points = ScaledMetric(wrappedValue: size.points, relativeTo: size.scalesWith.fontTextStyle)
  }

  public func body(content: Content) -> some View {
    content.font(.system(size: points))
  }
}

extension View {
  public func plaintaskFont(_ size: PlaintaskTextSize) -> some View {
    modifier(PlaintaskScaledFont(size))
  }
}
#endif
`;
}

export function renderKotlin(t) {
  const { colours, numbers, textSizes, cssOnly } = nativeTokens(t);
  const argb = ({ rgb, alpha }) => `0x${(alpha + rgb).toUpperCase()}`;
  const double = value => (Number.isInteger(value) ? `${value}.0` : `${value}`);
  const lines = [
    ...colours.map(c => `val ${c.name} = PlaintaskColor(light = ${argb(c.light)}, dark = ${argb(c.dark)})`),
    ...[...numbers, ...textSizes].map(n => `const val ${n.name}: Double = ${double(n.value)}`),
  ];

  return `// Plaintask — generated from tokens.json by build-tokens.mjs. Do not edit.
// Holds: each colour as 0xAARRGGBB for light and for dark; spacing, radius and sizes in dp; each type size, a name
// that starts with text, in sp at the default text size.
// CSS only, not in this file: ${cssOnly.join(', ')}.
package com.airshiplabs.plaintask.tokens

data class PlaintaskColor(val light: Long, val dark: Long)

object PlaintaskTokens {
${lines.map(line => `    ${line}`).join('\n')}
}
`;
}

export const GENERATED = { 'tokens.css': renderCss, 'PlaintaskTokens.swift': renderSwift, 'PlaintaskTokens.kt': renderKotlin };

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const here = new URL('.', import.meta.url);
  const tokens = JSON.parse(readFileSync(new URL('tokens.json', here), 'utf8'));
  const rendered = Object.entries(GENERATED).map(([file, render]) => [file, render(tokens)]);
  for (const [file, text] of rendered) {
    writeFileSync(fileURLToPath(new URL(file, here)), text);
    console.log(`${file} written from tokens.json`);
  }
}
