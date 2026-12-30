// Lightweight, zero-dependency Mandarin Pinyin generator for transit signage.
//
// Uses the runtime's built-in ICU `zh-CN-u-co-pinyin` collator to binary-search
// any CJK Unified Ideograph (`U+4E00..U+9FFF`) against the 404 standard toneless
// Mandarin syllable boundaries, layered under a small transit/place-name
// polyphone table (e.g. 佛 -> fo, 都 -> du, 埔 -> pu, 番禺 -> panyu).
//
// Pure `sim/` module (no DOM, canvas, or Three.js).

import { msg } from './i18n.ts'

/**
 * Strictly monotonic lower-bound Han characters for every Mandarin Pinyin
 * syllable in ICU `zh-CN-u-co-pinyin` collation order.
 */
const PINYIN_ANCHORS: ReadonlyArray<readonly [syllable: string, anchor: string]> = [
  ['a', '阿'], ['ai', '哀'], ['an', '安'], ['ang', '肮'], ['ao', '凹'],
  ['ba', '八'], ['bai', '掰'], ['ban', '扳'], ['bang', '邦'], ['bao', '包'],
  ['bei', '卑'], ['ben', '奔'], ['beng', '崩'], ['bi', '逼'], ['bian', '边'],
  ['biao', '标'], ['bie', '憋'], ['bin', '宾'], ['bing', '冰'], ['bo', '拨'], ['bu', '逋'],
  ['ca', '擦'], ['cai', '猜'], ['can', '参'], ['cang', '仓'], ['cao', '操'],
  ['ce', '册'], ['cen', '岑'], ['ceng', '曾'], ['cha', '叉'], ['chai', '钗'],
  ['chan', '搀'], ['chang', '昌'], ['chao', '抄'], ['che', '车'], ['chen', '嗔'],
  ['cheng', '称'], ['chi', '吃'], ['chong', '充'], ['chou', '抽'], ['chu', '出'],
  ['chua', '歘'], ['chuai', '揣'], ['chuan', '川'], ['chuang', '窗'], ['chui', '吹'],
  ['chun', '春'], ['chuo', '戳'], ['ci', '疵'], ['cong', '匆'], ['cou', '凑'],
  ['cu', '粗'], ['cuan', '汆'], ['cui', '催'], ['cun', '村'], ['cuo', '搓'],
  ['da', '搭'], ['dai', '呆'], ['dan', '丹'], ['dang', '当'], ['dao', '刀'],
  ['de', '得'], ['den', '扽'], ['deng', '灯'], ['di', '氐'], ['dia', '嗲'],
  ['dian', '颠'], ['diao', '刁'], ['die', '爹'], ['ding', '丁'], ['diu', '丢'],
  ['dong', '东'], ['dou', '都'], ['du', '督'], ['duan', '端'], ['dui', '堆'],
  ['dun', '吨'], ['duo', '多'],
  ['e', '讹'], ['ei', '诶'], ['en', '恩'], ['er', '儿'],
  ['fa', '发'], ['fan', '帆'], ['fang', '方'], ['fei', '飞'], ['fen', '分'],
  ['feng', '丰'], ['fou', '缶'], ['fu', '夫'],
  ['ga', '嘎'], ['gai', '该'], ['gan', '干'], ['gang', '刚'], ['gao', '高'],
  ['ge', '哥'], ['gei', '给'], ['gen', '根'], ['geng', '更'], ['gong', '工'],
  ['gou', '勾'], ['gu', '估'], ['gua', '瓜'], ['guai', '乖'], ['guan', '关'],
  ['guang', '光'], ['gui', '归'], ['gun', '滚'], ['guo', '郭'],
  ['ha', '哈'], ['hai', '嗨'], ['han', '酣'], ['hang', '夯'], ['hao', '蒿'],
  ['he', '喝'], ['hei', '黑'], ['hen', '痕'], ['heng', '亨'], ['hong', '轰'],
  ['hou', '侯'], ['hu', '呼'], ['hua', '花'], ['huai', '怀'], ['huan', '欢'],
  ['huang', '荒'], ['hui', '灰'], ['hun', '昏'], ['huo', '豁'],
  ['ji', '丌'], ['jia', '加'], ['jian', '尖'], ['jiang', '江'], ['jiao', '交'],
  ['jie', '阶'], ['jin', '今'], ['jing', '京'], ['jiong', '窘'], ['jiu', '纠'],
  ['ju', '居'], ['juan', '捐'], ['jue', '决'], ['jun', '军'],
  ['ka', '咖'], ['kai', '开'], ['kan', '刊'], ['kang', '康'], ['kao', '考'],
  ['ke', '科'], ['ken', '肯'], ['keng', '坑'], ['kong', '空'], ['kou', '抠'],
  ['ku', '枯'], ['kua', '夸'], ['kuai', '快'], ['kuan', '宽'], ['kuang', '框'],
  ['kui', '亏'], ['kun', '昆'], ['kuo', '扩'],
  ['la', '拉'], ['lai', '来'], ['lan', '兰'], ['lang', '郎'], ['lao', '捞'],
  ['le', '乐'], ['lei', '勒'], ['leng', '冷'], ['li', '哩'], ['lia', '俩'],
  ['lian', '连'], ['liang', '良'], ['liao', '撩'], ['lie', '列'], ['lin', '拎'],
  ['ling', '伶'], ['liu', '溜'], ['long', '龙'], ['lou', '搂'],
  ['lu', '噜'], ['lv', '驴'], ['luan', '乱'], ['lue', '略'], ['lun', '伦'], ['luo', '罗'],
  ['ma', '妈'], ['mai', '埋'], ['man', '蛮'], ['mang', '忙'], ['mao', '猫'],
  ['me', '么'], ['mei', '没'], ['men', '门'], ['meng', '蒙'], ['mi', '咪'],
  ['mian', '棉'], ['miao', '苗'], ['mie', '咩'], ['min', '民'], ['ming', '名'],
  ['miu', '谬'], ['mo', '摸'], ['mou', '谋'], ['mu', '母'],
  ['na', '那'], ['nai', '乃'], ['nan', '南'], ['nang', '囊'], ['nao', '挠'],
  ['ne', '呢'], ['nei', '内'], ['nen', '嫩'], ['neng', '能'], ['ni', '妮'],
  ['nian', '年'], ['niang', '娘'], ['niao', '鸟'], ['nie', '捏'], ['nin', '您'],
  ['ning', '宁'], ['niu', '牛'], ['nong', '农'], ['nou', '耨'], ['nu', '奴'],
  ['nv', '女'], ['nuan', '暖'], ['nue', '虐'], ['nuo', '挪'],
  ['o', '哦'], ['ou', '欧'],
  ['pa', '趴'], ['pai', '拍'], ['pan', '攀'], ['pang', '旁'], ['pao', '抛'],
  ['pei', '胚'], ['pen', '喷'], ['peng', '烹'], ['pi', '批'], ['pian', '偏'],
  ['piao', '飘'], ['pie', '撇'], ['pin', '拼'], ['ping', '平'], ['po', '坡'],
  ['pou', '剖'], ['pu', '扑'],
  ['qi', '七'], ['qia', '掐'], ['qian', '千'], ['qiang', '枪'], ['qiao', '敲'],
  ['qie', '切'], ['qin', '亲'], ['qing', '青'], ['qiong', '穷'], ['qiu', '丘'],
  ['qu', '区'], ['quan', '圈'], ['que', '缺'], ['qun', '群'],
  ['ran', '然'], ['rang', '嚷'], ['rao', '饶'], ['re', '惹'], ['ren', '人'],
  ['reng', '扔'], ['ri', '日'], ['rong', '容'], ['rou', '柔'], ['ru', '如'],
  ['ruan', '软'], ['rui', '蕊'], ['run', '润'], ['ruo', '若'],
  ['sa', '撒'], ['sai', '腮'], ['san', '三'], ['sang', '桑'], ['sao', '骚'],
  ['se', '色'], ['sen', '森'], ['seng', '僧'], ['sha', '杀'], ['shai', '筛'],
  ['shan', '山'], ['shang', '商'], ['shao', '梢'], ['she', '奢'], ['shei', '谁'],
  ['shen', '申'], ['sheng', '升'], ['shi', '诗'], ['shou', '收'], ['shu', '书'],
  ['shua', '刷'], ['shuai', '摔'], ['shuan', '栓'], ['shuang', '双'], ['shui', '水'],
  ['shun', '吮'], ['shuo', '说'], ['si', '司'], ['song', '松'], ['sou', '搜'],
  ['su', '苏'], ['suan', '酸'], ['sui', '虽'], ['sun', '孙'], ['suo', '缩'],
  ['ta', '他'], ['tai', '胎'], ['tan', '贪'], ['tang', '汤'], ['tao', '涛'],
  ['te', '特'], ['teng', '疼'], ['ti', '梯'], ['tian', '天'], ['tiao', '挑'],
  ['tie', '贴'], ['ting', '厅'], ['tong', '通'], ['tou', '偷'], ['tu', '突'],
  ['tuan', '湍'], ['tui', '推'], ['tun', '吞'], ['tuo', '托'],
  ['wa', '挖'], ['wai', '歪'], ['wan', '弯'], ['wang', '汪'], ['wei', '威'],
  ['wen', '温'], ['weng', '翁'], ['wo', '窝'], ['wu', '乌'],
  ['xi', '汐'], ['xia', '瞎'], ['xian', '先'], ['xiang', '乡'], ['xiao', '肖'],
  ['xie', '些'], ['xin', '心'], ['xing', '星'], ['xiong', '兄'], ['xiu', '修'],
  ['xu', '虚'], ['xuan', '宣'], ['xue', '薛'], ['xun', '勋'],
  ['ya', '丫'], ['yan', '烟'], ['yang', '央'], ['yao', '腰'], ['ye', '耶'],
  ['yi', '一'], ['yin', '音'], ['ying', '英'], ['yo', '哟'], ['yong', '拥'],
  ['you', '优'], ['yu', '迂'], ['yuan', '渊'], ['yue', '约'], ['yun', '晕'],
  ['za', '咂'], ['zai', '栽'], ['zan', '咱'], ['zang', '脏'], ['zao', '遭'],
  ['ze', '则'], ['zei', '贼'], ['zen', '怎'], ['zeng', '增'], ['zha', '扎'],
  ['zhai', '摘'], ['zhan', '沾'], ['zhang', '张'], ['zhao', '招'], ['zhe', '遮'],
  ['zhei', '这'], ['zhen', '真'], ['zheng', '争'], ['zhi', '之'], ['zhong', '中'],
  ['zhou', '州'], ['zhu', '朱'], ['zhua', '抓'], ['zhuai', '拽'], ['zhuan', '专'],
  ['zhuang', '妆'], ['zhui', '追'], ['zhun', '准'], ['zhuo', '桌'], ['zi', '资'],
  ['zong', '宗'], ['zou', '走'], ['zu', '租'], ['zuan', '钻'], ['zui', '嘴'],
  ['zun', '尊'], ['zuo', '作'],
]

/** Multi-character place-name polyphone overrides (longest-first). */
const PHRASE_OVERRIDES: ReadonlyArray<readonly [phrase: string, pinyin: string]> = [
  ['番禺', 'panyu'],
  ['车陂', 'chebei'],
  ['东莞', 'dongguan'],
  ['顺德', 'shunde'],
  ['重庆', 'chongqing'],
  ['长沙', 'changsha'],
  ['长春', 'changchun'],
  ['长隆', 'changlong'],
  ['长洲', 'changzhou'],
  ['朝阳', 'chaoyang'],
  ['厦门', 'xiamen'],
  ['黄埔', 'huangpu'],
  ['花都', 'huadu'],
  ['成都', 'chengdu'],
  ['首都', 'shoudu'],
  ['大埔', 'dapu'],
  ['乐从', 'lecong'],
  ['禅城', 'chancheng'],
]

/**
 * Single-character polyphone overrides where transit/place-name pronunciation
 * differs from ICU's default primary collation reading.
 */
const CHAR_OVERRIDES: Readonly<Record<string, string>> = {
  佛: 'fo',
  都: 'du',
  埔: 'pu',
  地: 'di',
  重: 'chong',
  长: 'chang',
  厦: 'xia',
  朝: 'chao',
  乐: 'le',
  禅: 'chan',
  莞: 'guan',
  区: 'qu',
  宁: 'ning',
  柏: 'bai',
  石: 'shi',
  和: 'he',
  中: 'zhong',
  单: 'shan',
  解: 'xie',
}

const HAN_RE = /[\u4e00-\u9fff]/

let pinyinCollator: Intl.Collator | null | undefined

function getPinyinCollator(): Intl.Collator | null {
  if (pinyinCollator !== undefined) return pinyinCollator
  try {
    pinyinCollator = new Intl.Collator('zh-CN-u-co-pinyin')
  } catch {
    pinyinCollator = null
  }
  return pinyinCollator
}

/** Convert one Han character to its toneless lowercase Mandarin Pinyin syllable. */
export function hanCharToPinyin(ch: string): string {
  const override = CHAR_OVERRIDES[ch]
  if (override !== undefined) return override
  const collator = getPinyinCollator()
  if (!collator) return ''
  if (collator.compare(ch, PINYIN_ANCHORS[0][1]) < 0) return ''
  let lo = 0
  let hi = PINYIN_ANCHORS.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (collator.compare(ch, PINYIN_ANCHORS[mid][1]) >= 0) lo = mid
    else hi = mid - 1
  }
  return PINYIN_ANCHORS[lo][0]
}

/**
 * Convert Chinese text into concatenated lowercase toneless Pinyin, keeping any
 * non-Han characters (Latin letters, digits, spaces, punctuation) intact.
 */
export function chineseToPinyin(text: string): string {
  let out = ''
  let i = 0
  while (i < text.length) {
    let matched = false
    for (const [phrase, py] of PHRASE_OVERRIDES) {
      if (text.startsWith(phrase, i)) {
        out += py
        i += phrase.length
        matched = true
        break
      }
    }
    if (matched) continue
    const ch = text[i]
    out += HAN_RE.test(ch) ? hanCharToPinyin(ch) : ch
    i++
  }
  return out
}

/** Capitalize the first letter of a Pinyin segment (`guangfo` -> `Guangfo`). */
function capitalize(word: string): string {
  return word.length === 0 ? '' : word[0].toUpperCase() + word.slice(1)
}

/**
 * Romanize a line stem for signage: contiguous Han runs become Capitalized
 * Pinyin (`广佛` -> `Guangfo`), while Latin acronyms/digits (`APM`, `S1`, `THZ1`)
 * keep their original casing.
 */
function romanizeLineStem(stem: string): string {
  const trimmed = stem.trim()
  if (trimmed === '') return ''
  let out = ''
  let i = 0
  while (i < trimmed.length) {
    if (HAN_RE.test(trimmed[i])) {
      let j = i + 1
      while (j < trimmed.length && HAN_RE.test(trimmed[j])) j++
      const py = chineseToPinyin(trimmed.slice(i, j))
      if (out.length > 0 && !/\s$/.test(out)) out += ' '
      out += capitalize(py)
      i = j
    } else {
      let j = i + 1
      while (j < trimmed.length && !HAN_RE.test(trimmed[j])) j++
      const seg = trimmed.slice(i, j).trim()
      if (seg.length > 0) {
        if (out.length > 0 && !/\s$/.test(out)) out += ' '
        out += seg
      }
      i = j
    }
  }
  return out.trim()
}

/**
 * Auto-generate the English/Pinyin sub-label printed on a Guangzhou non-number
 * line shield (e.g. `广佛线` -> `Guangfo Line`, `APM线` -> `APM Line`,
 * `佛山2号线` -> `Foshan Line 2`, `知识城线` -> `Zhishicheng Line`).
 *
 * Returns `''` when the line name is already purely Latin/English without a
 * trailing `线`, so an English-only name is not duplicated underneath itself.
 */
export function guangzhouLineEnglish(name: string): string {
  const trimmed = name.trim()
  if (trimmed === '') return ''
  const lineWord = msg('printed_line_word')

  // Prefixed numbered line such as `佛山2号线` -> `Foshan Line 2`.
  const prefixedNum = /^(.+?)\s*(\d+)\s*号线$/.exec(trimmed)
  if (prefixedNum) {
    const prefix = romanizeLineStem(prefixedNum[1])
    return prefix ? `${prefix} ${lineWord} ${prefixedNum[2]}` : `${lineWord} ${prefixedNum[2]}`
  }

  // Named line ending in `线` such as `广佛线` -> `Guangfo Line`, `APM线` -> `APM Line`.
  const namedLine = /^(.+?)线$/.exec(trimmed)
  if (namedLine) {
    const stem = romanizeLineStem(namedLine[1])
    return stem ? `${stem} ${lineWord}` : ''
  }

  // Chinese name without `线` (e.g. `广佛` -> `Guangfo`).
  if (HAN_RE.test(trimmed)) {
    return romanizeLineStem(trimmed)
  }

  return ''
}
