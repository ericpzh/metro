// Strict single-language display labels for People studio (zh vs en).
import { localizeCity, t } from '../studio-i18n.js';

export const BODY_SHORT_LABELS = {
  woman: ['女性', 'Woman'],
  man: ['男性', 'Man'],
  boy: ['男童', 'Boy'],
  girl: ['女童', 'Girl'],
};

export const BODY_FULL_LABELS = {
  woman: ['成年女性 · 林', 'Adult female · Lin'],
  man: ['成年男性 · 俊', 'Adult male · Jun'],
  boy: ['男童 · 晴', 'Boy · Haru'],
  girl: ['女童 · 结衣', 'Girl · Yui'],
};

export const BAG_LABELS = {
  none: ['无包', 'None'],
  daypack: ['双肩包', 'Daypack'],
  hiking: ['登山包', 'Hiking pack'],
  'shoulder-left': ['左单肩包', 'Shoulder bag (L)'],
  'shoulder-right': ['右单肩包', 'Shoulder bag (R)'],
  'crossbody-left': ['左斜挎包', 'Crossbody (L)'],
  'crossbody-right': ['右斜挎包', 'Crossbody (R)'],
  'handbag-left': ['左手提包', 'Handbag (L)'],
  'handbag-right': ['右手提包', 'Handbag (R)'],
  'purse-left': ['左小包', 'Purse (L)'],
  'purse-right': ['右小包', 'Purse (R)'],
};

export const HAIR_COLOR_LABELS = {
  black: ['黑色', 'Black'],
  chestnut: ['栗棕色', 'Chestnut'],
  'ash-brown': ['亚麻灰棕', 'Ash brown'],
  'honey-blonde': ['蜂蜜金', 'Honey blonde'],
  auburn: ['赤褐色', 'Auburn'],
  burgundy: ['酒红色', 'Burgundy'],
  'silver-ash': ['银灰色', 'Silver ash'],
};

export const HAIR_STYLE_LABELS = {
  F01: ['垂顺长直', 'Silk curtains'],
  F02: ['郁金香波波头', 'Tulip bob'],
  F03: ['高马尾瀑布发', 'High cascade'],
  F04: ['外翘层次发', 'Flipped layers'],
  F05: ['双马尾丝带', 'Twin ribbons'],
  F06: ['偏分短发', 'Side pixie'],
  F07: ['低发髻', 'Low chignon'],
  F08: ['公主切刘海', 'Princess fringe'],
  F09: ['双丸子头', 'Double buns'],
  F10: ['侧边麻花辫', 'Side braid'],
  M01: ['偏分短发', 'Side part'],
  M02: ['蓬松碎发', 'Tousled crop'],
  M03: ['中分八字发', 'Centre wings'],
  M04: ['飘逸中长发', 'Long sweep'],
  M05: ['背头短发', 'Brush up'],
  M06: ['狼尾层次发', 'Wolf cut'],
  M07: ['丸子头', 'Topknot'],
  M08: ['圆润短发', 'Round crop'],
  M09: ['微风碎发', 'Windswept'],
  M10: ['扎发层次', 'Tied layers'],
};

export const OUTFIT_LABELS = {
  commuter: ['通勤夹克', 'Commuter jacket'],
  stripe: ['条纹探险服', 'Striped explorer'],
  trail: ['粉色登山夹克', 'Pink trail jacket'],
  beach: ['夏日条纹衫', 'Summer stripes'],
  'navy-suit': ['藏青西装', 'Navy suit'],
  'charcoal-suit': ['炭灰西装', 'Charcoal suit'],
  'beige-blazer': ['米色西装外套', 'Beige blazer'],
  'tee-shorts': ['棉质 T 恤与短裤', 'Cotton T-shirt & shorts'],
  'polo-shorts': ['Polo 衫与休闲短裤', 'Polo & chino shorts'],
  'sport-shorts': ['运动 T 恤与短裤', 'Sport T-shirt & shorts'],
  'casual-shirt': ['休闲衬衫与长裤', 'Casual shirt & trousers'],
  'tee-skirt': ['T 恤与半身裙', 'T-shirt & skirt'],
  'blouse-skirt': ['衬衫与中长裙', 'Blouse & midi skirt'],
  'white-denim': ['白 T 恤与牛仔短裤', 'White tee & denim shorts'],
  'navy-sand': ['藏青 T 恤与沙色短裤', 'Navy tee & sand shorts'],
  'sage-stone': ['鼠尾草绿 T 恤与灰短裤', 'Sage tee & stone shorts'],
  'coral-navy': ['珊瑚粉 T 恤与藏青短裤', 'Coral tee & navy shorts'],
  'blue-cream': ['蓝色 Polo 衫与米白短裤', 'Blue polo & cream shorts'],
  'burgundy-sand': ['酒红 Polo 衫与沙色短裤', 'Burgundy polo & sand shorts'],
  'cream-navy': ['米白衬衫与藏青长裤', 'Cream shirt & navy trousers'],
  'olive-charcoal': ['橄榄绿衬衫与炭灰长裤', 'Olive shirt & charcoal trousers'],
  'black-khaki': ['黑 T 恤与卡其短裤', 'Black tee & khaki shorts'],
  'slate-suit': ['石板灰西装与蓝领带', 'Slate suit & blue tie'],
  'blue-navy-skirt': ['蓝 T 恤与藏青半身裙', 'Blue tee & navy skirt'],
  'rose-slate-skirt': ['玫瑰粉衬衫与灰裙', 'Rose blouse & slate skirt'],
  'street-trench': ['风衣与牛仔裤', 'Trench & jeans'],
  'street-suit': ['商务西装', 'Business suit'],
  'street-field': ['工装派克大衣', 'Field parka'],
  'street-cardigan': ['开衫与百褶裙', 'Cardigan & pleats'],
  'street-denim': ['牛仔夹克与连帽衫', 'Denim & hood'],
  'street-vest': ['羽绒马甲', 'Puffer vest'],
  'street-rain': ['雨衣与雨靴', 'Raincoat & wellies'],
  'street-breton': ['海魂条纹衫', 'Breton stripes'],
  'street-hoodie': ['卫衣与工装裤', 'Hoodie & cargos'],
  'street-bomber': ['菱格飞行员夹克', 'Quilted bomber'],
};

export const STAFF_ROLE_LABELS = {
  security: ['安检员', 'Security'],
  ticketing: ['票务员', 'Ticketing'],
  driver: ['列车司机', 'Train driver'],
  store: ['店员', 'Store clerk'],
  office: ['办公人员', 'Office staff'],
  mechanic: ['维修工', 'Mechanic'],
  cleaner: ['保洁员', 'Cleaner'],
};

export function localizeBodyShort(key, fallback) {
  const pair = BODY_SHORT_LABELS[key];
  return pair ? t(pair[0], pair[1]) : fallback ?? key;
}

export function localizeBodyFull(key, fallback) {
  const pair = BODY_FULL_LABELS[key];
  return pair ? t(pair[0], pair[1]) : fallback ?? key;
}

export function localizeBag(bagId) {
  const pair = BAG_LABELS[bagId];
  return pair ? t(pair[0], pair[1]) : bagId;
}

export function localizeHairColor(key, fallback) {
  const pair = HAIR_COLOR_LABELS[key];
  return pair ? t(pair[0], pair[1]) : fallback ?? key;
}

export function localizeHairLabel(code, fallback) {
  const pair = HAIR_STYLE_LABELS[code];
  return pair ? `${code} ${t(pair[0], pair[1])}` : fallback ?? code;
}

export function localizeOutfit(outfitId, fallback) {
  const pair = OUTFIT_LABELS[outfitId];
  return pair ? t(pair[0], pair[1]) : fallback ?? outfitId;
}

export function localizeStaffRole(roleKey, fallback) {
  const pair = STAFF_ROLE_LABELS[roleKey];
  return pair ? t(pair[0], pair[1]) : fallback ?? roleKey;
}

export { localizeCity };
