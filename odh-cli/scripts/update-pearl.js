#!/usr/bin/env node
/**
 * Update The Pearl deck cards with bilingual sentence explanations.
 */

import { AnkiConnect } from '../src/ankiconnect.js';

const EXPLANATIONS = {
  algae: {
    en: "The seaweed in the water waved and seemed to call the creature toward it.",
    zh: "海藻在水中摇摆，仿佛在召唤水中的生物——Kino潜入海底采珠，海底世界充满生命力",
  },
  trudged: {
    en: "They walked past where their house once stood—now burned to the ground—without even glancing at it.",
    zh: "他们疲惫地走过被烧成灰烬的家——珍珠带来的灾难让家园被毁，已经无心再看",
  },
  grapevine: {
    en: "His arms and legs got tangled in wild grapevines; he cried and made panicked sounds trying to stand up.",
    zh: "Kino在逃亡途中被野葡萄藤缠住，呜咽着挣扎——追杀者将至，处境绝望",
  },
  crouch: {
    en: "He got up too late—just then the moon rose above the horizon, so he ducked back down behind the bush.",
    zh: "他起身太晚，月亮升起暴露了位置——只得重新蹲回灌木丛后躲避追踪者",
  },
  crouched: {
    en: "For a moment he was a dark shape at the cave opening, bent low and silent—then he disappeared.",
    zh: "他在洞口蜷成一团黑影，沉默片刻后消失——Kino准备伏击三个追踪者",
  },
  stiffen: {
    en: "Juana looked at him and saw his back suddenly go tense and rigid.",
    zh: "Juana看到他的后背猛地绷紧——Kino瞬间察觉到了危险",
  },
  foliage: {
    en: "If there was water anywhere, it would be in that spot where you could see, even far away, a hint of green leaves.",
    zh: "在荒漠中，远处的一抹绿叶意味着那里可能有水——生存的希望在细节中",
  },
  shade: {
    en: "Every so often a big jackrabbit, bothered in its resting spot, would hop away and hide behind a rock.",
    zh: "长耳野兔被打扰，从阴凉处跳开躲到岩石后——沙漠环境的细微描写",
  },
  gleamed: {
    en: "Behind them on horseback was a dark-clothed man—his face masked—with a rifle shining in the sunlight across his saddle.",
    zh: "他们后面骑马的是蒙面黑衣人，鞍上的步枪在阳光下闪闪发光——追踪者出现",
  },
  sinister: {
    en: "Kino shoved the pearl back into his clothes; its music had turned dark and threatening, mixed now with the sound of evil.",
    zh: "Kino把珍珠塞回衣服，珍珠的音乐变得阴森——从希望变成了与邪恶交织的诅咒",
  },
  wary: {
    en: "His eyes were spellbound, but he could sense the watchful, cautious evil lurking outside—dark things waiting for him to step into the night.",
    zh: "他能感觉到外面那警惕的邪恶——黑暗中有东西等在夜里，等他走出来",
  },
  monstrosity: {
    en: "This thing is not a real pearl—it is an ugly, unnatural freak.",
    zh: "珍珠商故意贬低：\"这不是珍珠，是个怪物\"——商人合谋压价的经典场景",
  },
  tossed: {
    en: "The dealer's hand threw the pearl back carelessly, poked at it with a finger to insult it, then smiled a sad, scornful smile.",
    zh: "珍珠商随手扔回珍珠，用手指戳了戳以示羞辱，露出轻蔑的笑——合谋压价",
  },
  instinctively: {
    en: "Kino, without thinking, understood exactly how to create drama and tension.",
    zh: "Kino天生就会制造戏剧效果——他去卖珍珠时，全村人跟着，他本能地掌控场面",
  },
  solemn: {
    en: "The crowd was quiet and serious; they understood this was an important moment—any noisy kids were shushed immediately.",
    zh: "人群庄严肃穆，知道这天很重要——吵闹的孩子都被喝止，全村陪Kino去卖珍珠",
  },
  taut: {
    en: "Kino's eyes were half-closed and his cheeks were pulled tight with tension.",
    zh: "Kino半眯着眼，脸颊紧绷——他在极度紧张和警觉中",
  },
  subsided: {
    en: "The baby's muscle spasms slowly eased, and he relaxed under the doctor's touch.",
    zh: "婴儿的痉挛渐渐平息，在医生手下放松——被蝎子蜇后得到救治",
  },
  deftly: {
    en: "He worked with quick, skillful hands.",
    zh: "医生用灵巧快速的手法处理伤口——但讽刺的是这医生其实是个贪婪的庸医",
  },
  fringe: {
    en: "Juana got up from the fire, stepped back as he came in, and shielded the baby's face with the edge of her shawl.",
    zh: "Juana从火堆边站起，用披肩的边角遮住婴儿的脸——母亲本能地保护孩子",
  },
  clumsy: {
    en: "People knew about his poorly-done medical operations and the tiny brown coins he gave stingily as charity.",
    zh: "人们知道他那些拙劣的手术，和他施舍时那点可怜的铜板——讽刺医生的贪婪无能",
  },
  mound: {
    en: "The small wound was a bit wider with whitened edges, but the red swelling had spread further—forming a hard, raised bump.",
    zh: "小伤口扩成红肿的硬块——婴儿被蝎子蜇后，伤口恶化",
  },
  chord: {
    en: "Sometimes it swelled into a painful group of notes that grabbed your throat, saying: this is safety, this is warmth, this is everything.",
    zh: "音乐升腾成揪心的和弦：这就是安全，这就是温暖，这就是一切——Kino听到的\"家庭之歌\"",
  },
  traumatic: {
    en: "For Steinbeck, the huge fame from The Grapes of Wrath had been deeply painful and shocking.",
    zh: "《愤怒的葡萄》的巨大名声对斯坦贝克来说是痛苦的创伤——诺贝尔奖得主斯坦贝克的创作背景",
  },
};

const EN_PREFIX = '<br><br><span style="color:#555;font-size:0.9em;">💡 ';
const ZH_PREFIX = '<br><span style="color:#777;font-size:0.85em;">🇨🇳 ';

async function main() {
  const anki = new AnkiConnect('http://127.0.0.1:8765');
  const deckName = 'Kindle::John Steinbeck - The Pearl';

  const noteIds = await anki.findNotes(`deck:"${deckName}"`);
  if (!noteIds?.length) {
    console.log('No notes found in deck.');
    return;
  }

  const infos = await anki.notesInfo(noteIds);
  let updated = 0;
  let skipped = 0;

  for (const note of infos) {
    // Extract bare word from Front
    let frontRaw = (note.fields.Front?.value || '').replace(/<[^>]+>/g, '').trim();
    frontRaw = frontRaw.replace(/\[sound:[^\]]+\]/g, '').trim();
    frontRaw = frontRaw.replace(/\s*\([^)]*\)\s*$/, '').trim();
    const wordKey = frontRaw.toLowerCase();

    const expl = EXPLANATIONS[wordKey];
    if (!expl) {
      console.log(`  SKIP: "${wordKey}" — no explanation found`);
      skipped++;
      continue;
    }

    let back = note.fields.Back?.value || '';

    // Remove old 💡 explanation if present (from previous run), then add bilingual
    back = back.replace(/<br><br><span style="color:#555;font-size:0\.9em;">💡 .+?<\/span>/, '');

    // Add both explanations between definition and sentence
    const sentIdx = back.indexOf('<br><br><i>');
    const bilingual = EN_PREFIX + expl.en + '</span>' + ZH_PREFIX + expl.zh + '</span>';

    if (sentIdx >= 0) {
      back = back.slice(0, sentIdx) + bilingual + back.slice(sentIdx);
    } else {
      // Fallback: append before [sound:]
      const soundIdx = back.indexOf('[sound:');
      if (soundIdx >= 0) {
        back = back.slice(0, soundIdx) + bilingual + '<br><br>' + back.slice(soundIdx);
      } else {
        back += bilingual;
      }
    }

    try {
      await anki.updateNoteFields({ id: note.noteId, fields: { Back: back } });
      console.log(`  OK: ${wordKey}`);
      updated++;
    } catch (err) {
      console.log(`  ERROR: ${wordKey} — ${err.message}`);
    }
  }

  console.log(`\nUpdated: ${updated}, Skipped: ${skipped}`);
}

main().catch(err => { console.error(err); process.exit(1); });
