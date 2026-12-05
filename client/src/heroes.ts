import { CHARM_ROUNDS, DRAGON_PRIZE, FROST_REACH, FROST_STILL_ROLLS, FROST_TURNS, GUARD_REACH, JESTER_REACH, JESTER_TURNS, KING_THIEF_TIMES, THIEF_TIMES, type HeroKind, type HeroRole } from '../../shared/rules.ts';
import { POINTS } from '../../shared/scoring.ts';
import archerArt from './assets/heroes/archer.webp';
import deathArt from './assets/heroes/death.webp';
import engineerArt from './assets/heroes/engineer.webp';
import frostArt from './assets/heroes/frost.webp';
import guardianArt from './assets/heroes/guardian.webp';
import healerArt from './assets/heroes/healer.webp';
import jesterArt from './assets/heroes/jester.webp';
import riderArt from './assets/heroes/rider.webp';
import thiefArt from './assets/heroes/thief.webp';
import tricksterArt from './assets/heroes/trickster.webp';
import wizardArt from './assets/heroes/wizard.webp';
import archerFace from './assets/heroes/token-archer.webp';
import deathFace from './assets/heroes/token-death.webp';
import engineerFace from './assets/heroes/token-engineer.webp';
import frostFace from './assets/heroes/token-frost.webp';
import guardianFace from './assets/heroes/token-guardian.webp';
import healerFace from './assets/heroes/token-healer.webp';
import jesterFace from './assets/heroes/token-jester.webp';
import riderFace from './assets/heroes/token-rider.webp';
import thiefFace from './assets/heroes/token-thief.webp';
import tricksterFace from './assets/heroes/token-trickster.webp';
import wizardFace from './assets/heroes/token-wizard.webp';

const fa = (n: number) => n.toLocaleString('fa-IR');

/** How each category of heroes (HERO_ROLE) is shown on its cards. */
export const ROLE_LOOK: Record<HeroRole, { fa: string; icon: string; color: string; what: string }> = {
  attack: { fa: 'حمله', icon: '⚔️', color: '#c62828', what: 'می‌زند و منفجر می‌کند' },
  defence: { fa: 'دفاع', icon: '🛡️', color: '#1565c0', what: 'مهره‌هایت را نجات می‌دهد' },
  control: { fa: 'کنترل', icon: '🌀', color: '#6a1b9a', what: 'حریف را گیر می‌اندازد' },
  points: { fa: 'امتیاز', icon: '💰', color: '#ef6c00', what: 'امتیاز می‌گیرد' },
};

export interface HeroLook {
  /** Persian name, shown first; the English one goes in titles and the game log. */
  fa: string;
  en: string;
  /** The character, and what it carries. */
  face: string;
  badge: string;
  /** Its card's colours: deep, then light. */
  deep: string;
  light: string;
  /** Its piece's ring, and the badge with the squares it has left. */
  ring: string;
  dark: string;
  /** What it does, in a sentence or two, in Persian. */
  power: string;
  /** What it's good at, and where it falls short. */
  strengths: string[];
  weaknesses: string[];
  /** How it makes points for its player. */
  earns: string;
}

/** Each hero's picture, for its card (a hero without one shows its emoji on its colours). */
export const HERO_ART: Partial<Record<HeroKind, string>> = {
  archer: archerArt,
  engineer: engineerArt,
  guardian: guardianArt,
  frost: frostArt,
  thief: thiefArt,
  rider: riderArt,
  wizard: wizardArt,
  death: deathArt,
  healer: healerArt,
  jester: jesterArt,
  trickster: tricksterArt,
};

/** Each hero's round portrait, for its piece on the board (likewise). */
export const HERO_FACE: Partial<Record<HeroKind, string>> = {
  archer: archerFace,
  engineer: engineerFace,
  guardian: guardianFace,
  frost: frostFace,
  thief: thiefFace,
  rider: riderFace,
  wizard: wizardFace,
  death: deathFace,
  healer: healerFace,
  jester: jesterFace,
  trickster: tricksterFace,
};

/** How each hero looks and what its card says. */
export const HERO_LOOK: Record<HeroKind, HeroLook> = {
  archer: {
    fa: 'کماندار',
    en: 'Archer',
    face: '🧝',
    badge: '🏹',
    deep: '#1b5e20',
    light: '#a5d6a7',
    ring: '#43a047',
    dark: '#1b5e20',
    power: 'با هر تاس خودت تصمیم می‌گیری جلو برود یا عقب، و هر مهره و هیروی حریف را که رویش بایستد می‌زند. تنها هیرویی است که مهرهٔ معمولی را می‌زند.',
    strengths: ['هر حرکتش می‌تواند حریفی را به آشیانه بفرستد', 'جلو و عقب رفتن، هدف گرفتن را آسان می‌کند', 'زامبی را هم می‌زند، و اژدها را مثل یک مهرهٔ معمولی شکار می‌کند'],
    weaknesses: ['طولانی‌ترین استراحت را دارد', 'مهره‌های کنار نگهبانِ حریف را نمی‌تواند بزند', 'عقب رفتن هم از عمرش کم می‌کند'],
    earns: 'امتیاز زدنِ هر مهره و هیرو، مثل یک مهرهٔ معمولی',
  },
  engineer: {
    fa: 'مهندس بمب',
    en: 'Bomb engineer',
    face: '👷',
    badge: '🧨',
    deep: '#bf360c',
    light: '#ffcc80',
    ring: '#fb8c00',
    dark: '#b23c00',
    power: 'روی بمب حریف بایستد، آن بمب مال تو می‌شود؛ هیچ بمبی منفجرش نمی‌کند. آخر عمرش یک ابر بمب می‌گذارد و بعد خودش منفجر می‌شود و حریف‌های خانهٔ خودش و یک خانه جلو و عقبش را می‌برد.',
    strengths: ['بمب‌های حریف را علیه خودشان به کار می‌گیرد', 'انفجار آخرش فقط حریف‌ها را می‌برد، نه مهره‌های تو را', `جعبهٔ جادو برایش همیشه خوب است: ${fa(POINTS.boxBonus)} امتیاز یا یک جلیقه`],
    weaknesses: ['تا آخر عمرش کسی را مستقیم نمی‌زند', 'رد شدن از روی بمب کافی نیست، باید رویش بایستد', 'بمب اژدها را مال خودش نمی‌کند'],
    earns: 'از بمب‌هایی که مال خودش کرده، ابر بمب و انفجار آخرش',
  },
  guardian: {
    fa: 'نگهبان',
    en: 'Guardian',
    face: '💂',
    badge: '🛡️',
    deep: '#0d47a1',
    light: '#90caf9',
    ring: '#1e78e6',
    dark: '#0d2f7a',
    power: `تا روی صفحه است، مهره‌های تو روی خانهٔ خودش و ${fa(GUARD_REACH)} خانه جلو و عقبش را نه حریف می‌تواند بزند، نه اژدها بخورد، نه زامبی گاز بگیرد.`,
    strengths: ['محافظتش دائمی است، نه فقط یک بار', 'کوتاه‌ترین استراحت را دارد', 'روی جعبهٔ جادو همیشه یک جلیقه پیدا می‌کند که به هر مهره‌ات می‌پوشانی'],
    weaknesses: ['جلوی بمب و ابر بمب را نمی‌گیرد', 'خودش را می‌شود زد، و زدنش از بقیهٔ هیروها بیشتر می‌ارزد', 'از خانهٔ صف از کسی محافظت نمی‌کند'],
    earns: 'امتیاز نمی‌سازد؛ امتیاز و پیشرفت مهره‌هایت را حفظ می‌کند',
  },
  frost: {
    fa: 'یخ‌زن',
    en: 'Frost mage',
    face: '🥶',
    badge: '❄️',
    deep: '#006064',
    light: '#b2ebf2',
    ring: '#1e88e5',
    dark: '#0d3a80',
    power: `هر جا بایستد، مهره‌ها و هیروهای حریف تا ${fa(FROST_REACH)} خانه جلو و عقبش ${fa(FROST_TURNS)} نوبت یخ می‌زنند، و اژدها و زامبی‌های آن نزدیکی ${fa(FROST_STILL_ROLLS)} تاس سر جایشان می‌مانند.`,
    strengths: ['چند حریف را با هم متوقف می‌کند', 'اژدها و زامبی‌ها را مدتی بی‌خطر می‌کند'],
    weaknesses: ['خودش کسی را نمی‌زند؛ مهرهٔ یخ‌زده را باید کس دیگری بزند', 'باید نزدیک حریف بایستد'],
    earns: 'مستقیم امتیاز نمی‌سازد؛ فرصت زدن حریف‌های یخ‌زده را می‌دهد',
  },
  thief: {
    fa: 'دزد',
    en: 'Thief',
    face: '🥷',
    badge: '💰',
    deep: '#4a148c',
    light: '#ce93d8',
    ring: '#8e24aa',
    dark: '#3d0a5c',
    power: `کسی را نمی‌زند؛ هر جا بایستد از هر مهره و هیروی حریف آنجا ${fa(THIEF_TIMES)} برابرِ امتیاز زدنش را می‌دزدد، با جلیقه‌اش و جایزهٔ نفر اول. اگر دزدِ حریف را بدزدد، شاه دزد 👑 می‌شود و از او ${fa(KING_THIEF_TIMES)} برابر می‌دزدد.`,
    strengths: ['امتیاز مستقیم، بی‌آنکه کسی را به آشیانه بفرستد', 'پادشاه و مهره‌های جلو افتاده بیشتر می‌ارزند', `جعبهٔ جادو همیشه ${fa(POINTS.boxBonus)} امتیاز به او می‌دهد`],
    weaknesses: ['استراحتش طولانی است', 'باید درست روی خانهٔ حریف بایستد', 'حریف مهره‌ای از دست نمی‌دهد و به راهش ادامه می‌دهد'],
    earns: `دزدی: ${fa(THIEF_TIMES)} برابرِ امتیاز زدنِ هر مهره یا هیروی آنجا`,
  },
  rider: {
    fa: 'اژدهاسوار',
    en: 'Dragon rider',
    face: '🐲',
    badge: '🔥',
    deep: '#b71c1c',
    light: '#ffab91',
    ring: '#e53935',
    dark: '#8e0e0e',
    power: 'شکارچی اژدها و زامبی: اولین باری که اژدها یا زامبی بخواهد یکی از مهره‌هایت را بگیرد، جای آن فدا می‌شود. هر زامبی را که رویش بایستد می‌زند، و اگر روی اژدها فرود بیاید شکارش می‌کند.',
    strengths: [`شکار اژدها ${fa(DRAGON_PRIZE.king)} امتیاز دارد، مثل پادشاه`, 'زامبی‌ها را از سر راه برمی‌دارد', 'از هر جای مسیر مهره‌هایت را جلوی اژدها و زامبی حفظ می‌کند'],
    weaknesses: ['وقتی اژدها و زامبی نیست، کار زیادی نمی‌کند', 'فقط یک بار فدا می‌شود و بعد از بازی بیرون می‌رود', 'از خانهٔ صف از کسی محافظت نمی‌کند'],
    earns: `شکار اژدها (${fa(DRAGON_PRIZE.king)}) و زدن زامبی`,
  },
  wizard: {
    fa: 'جادوگر',
    en: 'Wizard',
    face: '🧙‍♀️',
    badge: '🪄',
    deep: '#004d40',
    light: '#a7ffeb',
    ring: '#00a88f',
    dark: '#00564a',
    power: `هر جا بایستد، مهره‌های حریف آنجا (به‌جز پادشاه) طلسم می‌شوند: ${fa(CHARM_ROUNDS)} دور مثل مهرهٔ تو هستند و تو حرکتشان می‌دهی.`,
    strengths: ['با مهرهٔ حریف می‌توانی حریف‌های دیگر را بزنی', 'مهرهٔ طلسم‌شده وارد خط خانهٔ صاحبش نمی‌شود و فقط دور مسیر می‌چرخد'],
    weaknesses: ['پادشاه را طلسم نمی‌کند', 'باید درست روی خانهٔ حریف بایستد', 'همه، حتی صاحب قبلی‌اش، می‌توانند مهرهٔ طلسم‌شده را بزنند'],
    earns: 'امتیاز زدن با مهره‌های طلسم‌شده',
  },
  death: {
    fa: 'مرگ',
    en: 'Death',
    face: '💀',
    badge: '⚰️',
    deep: '#212121',
    light: '#cfd8dc',
    ring: '#5d6d7e',
    dark: '#1c2833',
    power: `پادشاه‌ها و هیروهای حریف را می‌زند، ولی مهرهٔ معمولی را نه. هر پادشاهی که بزند، یکی از مهره‌هایی که آن حریف به خانه رسانده به آشیانه برمی‌گردد و ${fa(POINTS.home)} امتیازش مال تو می‌شود.`,
    strengths: ['ضربهٔ بزرگ به حریفی که جلو افتاده', 'هیروهای حریف را هم می‌زند'],
    weaknesses: ['به مهره‌های معمولی کاری ندارد', 'تا حریف مهره‌ای به خانه نرسانده، فقط امتیاز زدن پادشاه را دارد'],
    earns: `امتیاز زدن پادشاه و هیرو، به‌علاوهٔ ${fa(POINTS.home)} امتیازِ هر مهره‌ای که از خانه برمی‌گرداند`,
  },
  healer: {
    fa: 'طبیب',
    en: 'Healer',
    face: '🧑‍⚕️',
    badge: '🩺',
    deep: '#33691e',
    light: '#dcedc8',
    ring: '#7cb342',
    dark: '#33691e',
    power: 'تا روی صفحه است، اولین مهره‌ات که زده شود (با بمب، اژدها و زامبی هم) به‌جای آشیانه کنار طبیب زنده می‌شود.',
    strengths: ['مهرهٔ جلو افتاده را از برگشتن به آشیانه نجات می‌دهد', 'کوتاه‌ترین استراحت را دارد'],
    weaknesses: ['هر بار که بیاید فقط یک بار نجات می‌دهد', 'اگر زود زده شود، فایده‌ای ندارد'],
    earns: 'امتیاز نمی‌سازد؛ جلوی از دست رفتن پیشرفت را می‌گیرد',
  },
  jester: {
    fa: 'دلقک',
    en: 'Jester',
    face: '🤡',
    badge: '🎪',
    deep: '#880e4f',
    light: '#f8bbd0',
    ring: '#ec407a',
    dark: '#880e4f',
    power: `هر جا بایستد، مهره‌های حریف روی مسیر تا ${fa(JESTER_REACH)} خانه جلو و عقبش ${fa(JESTER_TURNS)} نوبتِ بعدیِ صاحبشان عقب‌عقب حرکت می‌کنند، بی‌پرش و بی‌پرواز.`,
    strengths: ['حریف را از خانه‌اش دور می‌کند', 'چند مهره را با هم گیر می‌اندازد', 'کوتاه‌ترین استراحت را دارد'],
    weaknesses: [`اثرش فقط ${fa(JESTER_TURNS)} نوبت است`, 'روی هیروها و مهره‌های خط خانه اثری ندارد'],
    earns: 'مستقیم امتیاز نمی‌سازد؛ حریف را عقب می‌اندازد',
  },
  trickster: {
    fa: 'شعبده‌باز',
    en: 'Trickster',
    face: '🎩',
    badge: '🃏',
    deep: '#311b92',
    light: '#d1c4e9',
    ring: '#673ab7',
    dark: '#311b92',
    power: 'هر بار که بیاید یک بار، اول نوبتت و قبل از تاس، جای یکی از مهره‌هایت روی مسیر را با هر مهرهٔ حریفی روی مسیر عوض می‌کنی: اول مهرهٔ خودت را بزن، بعد مهرهٔ او را.',
    strengths: ['یک جهش بزرگ: مهرهٔ عقب‌مانده‌ات جای جلوترین مهرهٔ حریف می‌رود', 'هر وقت بخواهی، نه فقط بعد از زده شدن'],
    weaknesses: ['هر بار که بیاید فقط یک بار', 'هیچ‌کدام از دو مهره نباید از خانهٔ خودش رد شود', 'مهرهٔ توی خط خانه یا طلسم‌شده را جابه‌جا نمی‌کند'],
    earns: 'مستقیم امتیاز نمی‌سازد؛ پیشرفت حریف را می‌دزدد',
  },
};
