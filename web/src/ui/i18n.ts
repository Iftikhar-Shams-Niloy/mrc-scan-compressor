/**
 * English and Bangla. Bangla is picked automatically from the browser's
 * languages and can be switched with the button in the header. The long "How it
 * works" text lives in index.html, one block per language.
 */
export type Lang = 'en' | 'bn';

type Text = string | readonly [one: string, other: string];

const en = {
  title: 'make scanned documents small',
  skip: 'Skip to content',
  tagline: 'Text, signatures and stamps stay readable and in colour.',
  privacy: 'Your images never leave this device. Works offline.',
  how: 'How it works',
  back: 'Back to the app',
  install: 'Install app',
  lang_switch: 'বাংলা',
  lang_switch_label: 'বাংলায় দেখুন (show in Bangla)',
  drop_title: 'Make scanned documents small',
  drop_here: 'Drop images or a folder here, or:',
  choose_images: 'Choose images',
  choose_folder: 'Choose folder',
  drop_hint: 'JPG, PNG, WEBP, BMP or HEIC. Your originals are never changed.',
  folder_hint: 'Choose folder writes the results into a “compressed” folder inside it.',
  settings: 'Settings',
  look: 'Look',
  mode_color: 'Colour',
  mode_gray: 'Grayscale',
  mode_bw: 'Black & white',
  colors: 'Colours',
  shades: 'Shades of grey',
  colors_help:
    'Fewer colours make smaller files. 16 suits most documents; use more if a stamp or signature looks wrong.',
  presets: 'Common choices',
  resolution: 'Resolution',
  res_full: '100% (full)',
  res_custom: 'Custom…',
  custom_percent: 'Custom resolution, in percent',
  resize_only: 'Only reduce resolution',
  resize_only_help: 'Keeps the file type and every colour; only the pixel size shrinks.',
  resize_only_needs: 'Choose a resolution below 100% first.',
  warn_small: 'Below 50%, small print and stamps may become hard to read.',
  summary_compress: '{mode} · {colors} · {scale}%',
  summary_colors: ['{n} colour', '{n} colours'],
  summary_shades: ['{n} shade', '{n} shades'],
  summary_resize: 'Resolution only · {scale}%',
  results: 'Results',
  save: 'Save',
  save_all: 'Save all',
  save_zip: 'Save all as ZIP',
  share_all: 'Share all',
  share_batch: 'Share {from}–{to} of {n}',
  clear: 'Clear',
  redo: 'Redo with the new settings',
  compare: 'Compare',
  retry: 'Try again',
  stage_queued: 'Waiting…',
  stage_decode: 'Opening…',
  stage_analyse: 'Analysing…',
  stage_encode: 'Encoding…',
  stage_optimise: 'Optimising…',
  smaller: '{p}% smaller',
  in_folder: 'Saved in “compressed”',
  unchanged: 'Could not be made smaller: the original is kept as it is.',
  total_working: 'Working on {i} of {n}…',
  total_done: ['{n} file: {a} → {b} ({p}% smaller)', '{n} files: {a} → {b} ({p}% smaller)'],
  total_failed: ['{n} could not be compressed.', '{n} could not be compressed.'],
  folder_status: 'Folder “{name}”: {n} to do, {s} already done.',
  folder_nothing: 'Nothing new in “{name}”: every image already has a result in “compressed”.',
  folder_error: 'Could not write into this folder. Check that the browser may change it.',
  err_unsupported: 'This file type can’t be opened here. Use JPG, PNG, WEBP, BMP or HEIC.',
  err_tiff:
    'Browsers can’t open TIFF files. Convert it to PNG or JPG first, or use the Windows program.',
  err_decode:
    'This image could not be opened. It may be damaged, or this browser can’t read the format (HEIC opens in Safari only).',
  err_memory:
    'Not enough memory for this image. Close other tabs or apps and try again, or choose a lower resolution.',
  err_internal: 'Something went wrong with this file.',
  note_not_optimised: 'Saved without the extra optimisation (WebAssembly is unavailable).',
  note_webp_as_png: 'This browser can’t write WEBP, so it was saved as PNG.',
  note_converted_to_jpeg: 'Saved as JPEG, because browsers can’t write this format.',
  note_jpeg_fallback: 'Saved with the browser’s own JPEG encoder.',
  compare_title: 'Compare',
  show_original: 'Original',
  show_result: 'Result',
  compare_hint: 'Tap the image to switch between the original and the result.',
  zoom_fit: 'Whole page',
  zoom_full: '100%',
  close: 'Close',
  original_unavailable: 'This browser can’t show the original (for example HEIC outside Safari).',
  ios_tip: 'To install on iPhone or iPad: tap Share, then “Add to Home Screen”.',
  ok: 'OK',
  update_ready: 'A new version is ready. It loads when you clear the results.',
  reload: 'Reload now',
  offline_ready: 'Ready to work offline.',
  share_failed: 'Sharing didn’t work. Try saving one file at a time.',
  zip_name: 'compressed',
} satisfies Record<string, Text>;

export type Key = keyof typeof en;

const bn: Record<Key, Text> = {
  title: 'স্ক্যান করা কাগজপত্র ছোট করুন',
  skip: 'মূল অংশে যান',
  tagline: 'লেখা, সই আর সিল থাকে স্পষ্ট ও রঙিন।',
  privacy: 'আপনার ছবি এই ডিভাইসের বাইরে কোথাও যায় না। ইন্টারনেট ছাড়াও কাজ করে।',
  how: 'কীভাবে কাজ করে',
  back: 'অ্যাপে ফিরে যান',
  install: 'অ্যাপ ইনস্টল করুন',
  lang_switch: 'English',
  lang_switch_label: 'Show in English (ইংরেজিতে দেখুন)',
  drop_title: 'স্ক্যান করা কাগজপত্র ছোট করুন',
  drop_here: 'ছবি বা ফোল্ডার এখানে ছেড়ে দিন, অথবা:',
  choose_images: 'ছবি বেছে নিন',
  choose_folder: 'ফোল্ডার বেছে নিন',
  drop_hint: 'JPG, PNG, WEBP, BMP বা HEIC। আপনার মূল ফাইল কখনো বদলানো হয় না।',
  folder_hint: 'ফোল্ডার বেছে নিলে ফলাফল তার ভেতরের “compressed” ফোল্ডারে রাখা হয়।',
  settings: 'সেটিংস',
  look: 'ধরন',
  mode_color: 'রঙিন',
  mode_gray: 'ধূসর',
  mode_bw: 'সাদা-কালো',
  colors: 'রঙের সংখ্যা',
  shades: 'ধূসরের ধাপ',
  colors_help:
    'রং যত কম, ফাইল তত ছোট। বেশিরভাগ কাগজের জন্য ১৬ যথেষ্ট; সিল বা সই ঠিকমতো না দেখালে বাড়িয়ে দিন।',
  presets: 'সাধারণ পছন্দ',
  resolution: 'রেজোলিউশন',
  res_full: '১০০% (পুরো)',
  res_custom: 'নিজে ঠিক করুন…',
  custom_percent: 'নিজের রেজোলিউশন, শতাংশে',
  resize_only: 'শুধু রেজোলিউশন কমান',
  resize_only_help: 'ফাইলের ধরন আর সব রং একই থাকে; শুধু ছবির মাপ ছোট হয়।',
  resize_only_needs: 'আগে ১০০%-এর কম একটি রেজোলিউশন বেছে নিন।',
  warn_small: '৫০%-এর নিচে ছোট লেখা ও সিল পড়তে কষ্ট হতে পারে।',
  summary_compress: '{mode} · {colors} · {scale}%',
  summary_colors: '{n}টি রং',
  summary_shades: '{n} ধাপ',
  summary_resize: 'শুধু রেজোলিউশন · {scale}%',
  results: 'ফলাফল',
  save: 'সেভ করুন',
  save_all: 'সব সেভ করুন',
  save_zip: 'সব একসাথে ZIP করে সেভ করুন',
  share_all: 'সব শেয়ার করুন',
  share_batch: 'শেয়ার করুন ({n}টির মধ্যে {from}–{to})',
  clear: 'মুছে ফেলুন',
  redo: 'নতুন সেটিংসে আবার করুন',
  compare: 'তুলনা করুন',
  retry: 'আবার চেষ্টা করুন',
  stage_queued: 'অপেক্ষায়…',
  stage_decode: 'খোলা হচ্ছে…',
  stage_analyse: 'বিশ্লেষণ হচ্ছে…',
  stage_encode: 'তৈরি হচ্ছে…',
  stage_optimise: 'আরও ছোট করা হচ্ছে…',
  smaller: '{p}% ছোট',
  in_folder: '“compressed” ফোল্ডারে সেভ হয়েছে',
  unchanged: 'এর চেয়ে ছোট করা গেল না: মূল ফাইলটিই রাখা হলো।',
  total_working: '{n}টির মধ্যে {i} নম্বরটি চলছে…',
  total_done: '{n}টি ফাইল: {a} → {b} ({p}% ছোট)',
  total_failed: '{n}টি ছোট করা যায়নি।',
  folder_status: '“{name}” ফোল্ডার: {n}টি বাকি, {s}টি আগেই করা।',
  folder_nothing: '“{name}” ফোল্ডারে নতুন কিছু নেই: সব ছবির ফলাফল আগেই “compressed”-এ আছে।',
  folder_error: 'এই ফোল্ডারে লেখা গেল না। ব্রাউজারকে ফোল্ডারটি বদলানোর অনুমতি দিয়েছেন কি না দেখুন।',
  err_unsupported: 'এই ধরনের ফাইল এখানে খোলা যায় না। JPG, PNG, WEBP, BMP বা HEIC ব্যবহার করুন।',
  err_tiff:
    'ব্রাউজারে TIFF খোলা যায় না। আগে PNG বা JPG-তে বদলে নিন, অথবা Windows প্রোগ্রামটি ব্যবহার করুন।',
  err_decode:
    'ছবিটি খোলা গেল না। ফাইলটি নষ্ট হতে পারে, অথবা এই ব্রাউজার এই ধরন পড়তে পারে না (HEIC শুধু Safari-তে খোলে)।',
  err_memory:
    'এই ছবির জন্য যথেষ্ট মেমরি নেই। অন্য ট্যাব বা অ্যাপ বন্ধ করে আবার চেষ্টা করুন, অথবা কম রেজোলিউশন বেছে নিন।',
  err_internal: 'এই ফাইলে কোনো একটা সমস্যা হয়েছে।',
  note_not_optimised: 'বাড়তি অপ্টিমাইজেশন ছাড়া সেভ হয়েছে (WebAssembly চালু নেই)।',
  note_webp_as_png: 'এই ব্রাউজার WEBP লিখতে পারে না, তাই PNG হিসেবে সেভ হয়েছে।',
  note_converted_to_jpeg: 'JPEG হিসেবে সেভ হয়েছে, কারণ ব্রাউজার এই ধরন লিখতে পারে না।',
  note_jpeg_fallback: 'ব্রাউজারের নিজস্ব JPEG এনকোডারে সেভ হয়েছে।',
  compare_title: 'তুলনা',
  show_original: 'মূল',
  show_result: 'ফলাফল',
  compare_hint: 'ছবিতে ট্যাপ করে মূল আর ফলাফলের মধ্যে বদলান।',
  zoom_fit: 'পুরো পাতা',
  zoom_full: '১০০%',
  close: 'বন্ধ করুন',
  original_unavailable: 'এই ব্রাউজার মূল ছবিটি দেখাতে পারে না (যেমন Safari ছাড়া HEIC)।',
  ios_tip: 'iPhone বা iPad-এ ইনস্টল করতে: Share বোতামে ট্যাপ করুন, তারপর “Add to Home Screen”।',
  ok: 'ঠিক আছে',
  update_ready: 'নতুন সংস্করণ তৈরি। ফলাফল মুছে ফেললে সেটি চালু হবে।',
  reload: 'এখনই নতুন করে খুলুন',
  offline_ready: 'এখন ইন্টারনেট ছাড়াও কাজ করবে।',
  share_failed: 'শেয়ার করা গেল না। একটি একটি করে সেভ করে দেখুন।',
  zip_name: 'compressed',
};

const DICTS: Record<Lang, Record<Key, Text>> = { en, bn };
const STORE_KEY = 'mrc-scan-compressor.lang';

let lang: Lang = initialLang();
let numberFormat = new Intl.NumberFormat(locale());

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(STORE_KEY);
    if (saved === 'en' || saved === 'bn') return saved;
  } catch {
    // storage blocked: fall through to the browser's languages
  }
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const l of langs) {
    if (/^bn\b/i.test(l)) return 'bn';
    if (/^en\b/i.test(l)) return 'en';
  }
  return 'en';
}

function locale(): string {
  return lang === 'bn' ? 'bn-BD' : 'en';
}

export function currentLang(): Lang {
  return lang;
}

export function setLang(next: Lang): void {
  lang = next;
  numberFormat = new Intl.NumberFormat(locale());
  try {
    localStorage.setItem(STORE_KEY, next);
  } catch {
    // not remembered, still switched
  }
}

/** A number in the current language's digits. */
export function num(n: number, digits = 0): string {
  if (digits === 0) return numberFormat.format(n);
  return new Intl.NumberFormat(locale(), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n);
}

/** Bytes, the way the CLI prints them (KB up to 10 MB, then MB); tiny files in bytes. */
export function bytes(n: number): string {
  if (n < 1024) return `${num(n)} B`;
  if (n < 10 * 1024 * 1024) return `${num(Math.round(n / 1024))} KB`;
  return `${num(n / (1024 * 1024), 1)} MB`;
}

/** Percentage saved, never shown as 100% unless it really is. */
export function percentSaved(before: number, after: number): number {
  if (!before) return 0;
  return Math.min(99, Math.max(0, Math.round(((before - after) * 100) / before)));
}

export function t(key: Key, params: Record<string, string | number> = {}): string {
  let text = DICTS[lang][key] ?? en[key];
  if (typeof text !== 'string') {
    const n = typeof params.n === 'number' ? params.n : 0;
    text = new Intl.PluralRules(locale()).select(n) === 'one' ? text[0] : text[1];
  }
  return text.replace(/\{(\w+)\}/g, (_, name: string) => {
    const v = params[name];
    if (v === undefined) return `{${name}}`;
    return typeof v === 'number' ? num(v) : v;
  });
}

/**
 * Fill in every [data-i18n] element's text and [data-i18n-attr] attributes
 * ("aria-label:key; title:key2"), and show the matching [data-lang] blocks.
 */
export function translatePage(root: ParentNode = document): void {
  document.documentElement.lang = lang;
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n]')) {
    el.textContent = t(el.dataset.i18n as Key);
  }
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n-attr]')) {
    for (const pair of el.dataset.i18nAttr!.split(';')) {
      const [attr, key] = pair.split(':').map((s) => s.trim());
      if (attr && key) el.setAttribute(attr, t(key as Key));
    }
  }
  for (const el of root.querySelectorAll<HTMLElement>('[data-lang]')) {
    el.hidden = el.dataset.lang !== lang;
  }
}
