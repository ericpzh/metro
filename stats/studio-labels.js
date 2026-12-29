/**
 * Human-readable bilingual aliases for Studio model IDs shown on /stats/.
 * Mirrors model/src/i18n/messages.js so Stats and Studio use identical names.
 */

const CITIES = {
  guangzhou: { zh: '广州', en: 'Guangzhou' },
  shenzhen: { zh: '深圳', en: 'Shenzhen' },
  shanghai: { zh: '上海', en: 'Shanghai' },
  beijing: { zh: '北京', en: 'Beijing' },
  chengdu: { zh: '成都', en: 'Chengdu' },
  chongqing: { zh: '重庆', en: 'Chongqing' },
  wuhan: { zh: '武汉', en: 'Wuhan' },
  nanjing: { zh: '南京', en: 'Nanjing' },
  tianjin: { zh: '天津', en: 'Tianjin' },
  hangzhou: { zh: '杭州', en: 'Hangzhou' },
  xian: { zh: '西安', en: "Xi'an" },
  zhengzhou: { zh: '郑州', en: 'Zhengzhou' },
}

const ROLES = {
  security: { zh: '安检员', en: 'Security' },
  ticketing: { zh: '票务员', en: 'Ticketing' },
  driver: { zh: '列车司机', en: 'Train driver' },
  store: { zh: '店员', en: 'Store clerk' },
  office: { zh: '办公人员', en: 'Office staff' },
  mechanic: { zh: '维修工', en: 'Mechanic' },
  cleaner: { zh: '保洁员', en: 'Cleaner' },
}

const HAIRS = {
  F01: { zh: '垂顺长直', en: 'Silk curtains' },
  F02: { zh: '郁金香波波头', en: 'Tulip bob' },
  F03: { zh: '高马尾瀑布发', en: 'High cascade' },
  F04: { zh: '外翘层次发', en: 'Flipped layers' },
  F05: { zh: '双马尾丝带', en: 'Twin ribbons' },
  F06: { zh: '偏分短发', en: 'Side pixie' },
  F07: { zh: '低发髻', en: 'Low chignon' },
  F08: { zh: '公主切刘海', en: 'Princess fringe' },
  F09: { zh: '双丸子头', en: 'Double buns' },
  F10: { zh: '侧边麻花辫', en: 'Side braid' },
  M01: { zh: '偏分短发', en: 'Side part' },
  M02: { zh: '蓬松碎发', en: 'Tousled crop' },
  M03: { zh: '中分八字发', en: 'Curtain fringe' },
  M04: { zh: '飘逸中长发', en: 'Long sweep' },
  M05: { zh: '背头短发', en: 'Slick back' },
  M06: { zh: '狼尾层次发', en: 'Wolf cut' },
  M07: { zh: '丸子头', en: 'Topknot' },
  M08: { zh: '圆润短发', en: 'Round crop' },
  M09: { zh: '微风碎发', en: 'Windswept' },
  M10: { zh: '扎发层次', en: 'Tied layers' },
}

const OUTFITS = {
  commuter: { zh: '通勤夹克', en: 'Commuter jacket' },
  stripe: { zh: '条纹探险服', en: 'Striped explorer outfit' },
  trail: { zh: '粉色登山夹克', en: 'Pink trail jacket' },
  beach: { zh: '夏日条纹衫', en: 'Summer striped shirt' },
  'navy-suit': { zh: '藏青西装', en: 'Navy suit' },
  'charcoal-suit': { zh: '炭灰西装', en: 'Charcoal suit' },
  'beige-blazer': { zh: '米色西装外套', en: 'Beige blazer' },
  'tee-shorts': { zh: '棉质 T 恤与短裤', en: 'Cotton T-shirt & shorts' },
  'polo-shorts': { zh: 'Polo 衫与休闲短裤', en: 'Polo & casual shorts' },
  'sport-shorts': { zh: '运动 T 恤与短裤', en: 'Sports T-shirt & shorts' },
  'casual-shirt': { zh: '休闲衬衫与长裤', en: 'Casual shirt & trousers' },
  'tee-skirt': { zh: 'T 恤与半身裙', en: 'T-shirt & skirt' },
  'blouse-skirt': { zh: '衬衫与中长裙', en: 'Blouse & long skirt' },
  'white-denim': { zh: '白 T 恤与牛仔短裤', en: 'White tee & denim shorts' },
  'navy-sand': { zh: '藏青 T 恤与沙色短裤', en: 'Navy tee & sand shorts' },
  'sage-stone': { zh: '灰绿 T 恤与灰短裤', en: 'Sage tee & grey shorts' },
  'coral-navy': { zh: '珊瑚粉 T 恤与藏青短裤', en: 'Coral tee & navy shorts' },
  'blue-cream': { zh: '蓝色 Polo 衫与米白短裤', en: 'Blue polo & cream shorts' },
  'burgundy-sand': { zh: '酒红 Polo 衫与卡其短裤', en: 'Burgundy polo & khaki shorts' },
  'cream-navy': { zh: '米白衬衫与藏青长裤', en: 'Cream shirt & navy trousers' },
  'olive-charcoal': { zh: '橄榄绿衬衫与炭灰长裤', en: 'Olive shirt & charcoal trousers' },
  'black-khaki': { zh: '黑 T 恤与卡其短裤', en: 'Black tee & khaki shorts' },
  'slate-suit': { zh: '深灰西装与蓝领带', en: 'Dark grey suit & blue tie' },
  'blue-navy-skirt': { zh: '蓝 T 恤与藏青半身裙', en: 'Blue tee & navy skirt' },
  'rose-slate-skirt': { zh: '玫瑰粉衬衫与灰裙', en: 'Rose blouse & grey skirt' },
  'street-trench': { zh: '风衣与牛仔裤', en: 'Trench coat & jeans' },
  'street-suit': { zh: '商务西装', en: 'Business suit' },
  'street-field': { zh: '工装派克大衣', en: 'Field parka' },
  'street-cardigan': { zh: '开衫与百褶裙', en: 'Cardigan & pleated skirt' },
  'street-denim': { zh: '牛仔夹克与连帽衫', en: 'Denim jacket & hoodie' },
  'street-vest': { zh: '羽绒马甲', en: 'Puffer vest' },
  'street-rain': { zh: '雨衣与雨靴', en: 'Raincoat & rain boots' },
  'street-breton': { zh: '海魂条纹衫', en: 'Striped sailor shirt' },
  'street-hoodie': { zh: '卫衣与工装裤', en: 'Hoodie & cargo pants' },
  'street-bomber': { zh: '菱格飞行员夹克', en: 'Quilted bomber jacket' },
}

const TRAIN_PARTS = {
  consist: { zh: '三节编组', en: '3-Car Consist' },
  consist6: { zh: '六节编组', en: '6-Car Consist' },
  'cab-lead': { zh: '车头（前照灯）', en: 'Front cab (headlights)' },
  'cab-trail': { zh: '车尾（尾灯）', en: 'Rear cab (tail lights)' },
  mid: { zh: '中间车', en: 'Middle car' },
  'roof-plain': { zh: '平车顶', en: 'Plain roof' },
  'roof-well': { zh: '下沉式车顶', en: 'Recessed roof' },
  gangway: { zh: '车厢连接处', en: 'Gangway' },
  pantograph: { zh: '受电弓', en: 'Pantograph' },
  'collector-shoe': { zh: '集电靴', en: 'Collector shoe' },
}

function pickLang(table, lang) {
  const l = lang === 'en' ? 'en' : 'zh'
  return Object.fromEntries(Object.entries(table).map(([k, v]) => [k, v[l]]))
}

export function studioLabelBundle(lang) {
  const isEn = lang === 'en'
  return {
    isEn,
    cities: pickLang(CITIES, lang),
    roles: pickLang(ROLES, lang),
    hairs: pickLang(HAIRS, lang),
    outfits: pickLang(OUTFITS, lang),
    trainParts: pickLang(TRAIN_PARTS, lang),
    cityBadgePrefix: isEn ? 'City badge · ' : '城市标识 · ',
  }
}

export function formatStudioModelLabel(category, modelId, lang = 'zh') {
  const id = String(modelId || '')
  const b = studioLabelBundle(lang)
  if (category === 'hair') {
    return b.hairs[id] ? `${id} · ${b.hairs[id]}` : id
  }
  if (category === 'outfit') {
    return b.outfits[id] || id
  }
  if (category === 'staff') {
    const idx = id.lastIndexOf('-')
    if (idx > 0) {
      const city = id.slice(0, idx)
      const role = id.slice(idx + 1)
      if (b.cities[city] || b.roles[role]) {
        return `${b.cities[city] || city} · ${b.roles[role] || role}`
      }
    }
    return id
  }
  if (category === 'train') {
    if (b.trainParts[id]) return b.trainParts[id]
    const consist = /^([A-Za-z])-(consist6?)$/.exec(id)
    if (consist) {
      const stock = consist[1].toUpperCase()
      const kind = b.trainParts[consist[2]] || consist[2]
      return b.isEn ? `Type ${stock} · ${kind}` : `${stock} 型 · ${kind}`
    }
    const mark = /^train-mark-([a-z0-9-]+)$/.exec(id)
    if (mark) {
      return `${b.cityBadgePrefix}${b.cities[mark[1]] || mark[1]}`
    }
    const part = /^train-([a-z])-(cab-lead|cab-trail|mid|roof-plain|roof-well|gangway)$/.exec(id)
    if (part) {
      const stock = part[1].toUpperCase()
      const kind = b.trainParts[part[2]] || part[2]
      return b.isEn ? `Type ${stock} · ${kind}` : `${stock} 型 · ${kind}`
    }
    return id
  }
  return id
}
