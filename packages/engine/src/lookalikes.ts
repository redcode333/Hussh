// Cyrillic and Greek letters that look like Latin ones, listed in the same order as LATIN.
const CYRILLIC = '\u0410\u0412\u0415\u041A\u041C\u041D\u041E\u0420\u0421\u0422\u0423\u0425\u0430\u0435\u043E\u0440\u0441\u0443\u0445\u043A\u0406\u0456\u0408\u0458\u0405\u0455';
const CYRILLIC_LATIN = 'ABEKMHOPCTYXaeopcyxkIiJjSs';
const GREEK = '\u0391\u0392\u0395\u0396\u0397\u0399\u039A\u039C\u039D\u039F\u03A1\u03A4\u03A5\u03A7\u03B1\u03BF\u03C1\u03BD\u03B9\u03BA\u03C5';
const GREEK_LATIN = 'ABEZHIKMNOPTYXaopviku';

const FROM = CYRILLIC + GREEK;
const TO = CYRILLIC_LATIN + GREEK_LATIN;
const LOOKALIKE = new RegExp(`[${FROM}]`, 'g');
const HAS_LOOKALIKE = new RegExp(`[${FROM}]`);

/**
 * Swap look-alikes for Latin letters, only in a space-separated word that also has
 * real ASCII letters, so that Russian and Greek text stays as it is. Every swap is
 * one character for one character, so offsets do not move.
 */
export function foldLookalikes(text: string): string {
  if (!HAS_LOOKALIKE.test(text)) return text;
  return text.replace(/\S+/g, (word) =>
    /[A-Za-z]/.test(word) ? word.replace(LOOKALIKE, (c) => TO.charAt(FROM.indexOf(c))) : word,
  );
}
