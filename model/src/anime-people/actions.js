import { t } from '../studio-i18n.js';

// Canonical registry of ALL 36 human animations across Unity and Web:
//   - 4 locomotion clips (Idle, WalkSlow, Walk, WalkFast)
//   - 6 vertical circulation actions (StairsUp, StairsDown, Escalator Up/Down L/R)
//   - 12 station passenger activities (with Default / Right / Left hand modes -> 42 baked clips)
//   - 14 station staff work occupations (StationStaffWorkPoser + AnimeContactRig.Staff)

export const ACTION_GROUPS = [
  { id: 'locomotion', zh: '步行与站立', en: 'Locomotion', label: 'Locomotion / 步行与站立' },
  { id: 'vertical', zh: '楼梯与扶梯', en: 'Stairs & Escalators', label: 'Stairs & Escalators / 楼梯与扶梯' },
  { id: 'activity', zh: '乘客设施交互', en: 'Passenger Activities', label: 'Passenger Activities / 乘客设施交互' },
  { id: 'staff', zh: '员工岗位动作（14）', en: 'Staff Work (14)', label: 'Staff Work (14) / 员工岗位动作' },
];

export const ALL_ACTIONS = [
  // Locomotion (4)
  { id: 'Walk', group: 'locomotion', zh: '行走', en: 'Medium walk', label: 'Medium walk / 行走', hasHands: false, duration: 1.12, loop: true },
  { id: 'WalkSlow', group: 'locomotion', zh: '慢走', en: 'Slow walk', label: 'Slow walk / 慢走', hasHands: false, duration: 1.12, loop: true },
  { id: 'WalkFast', group: 'locomotion', zh: '快走', en: 'Fast walk', label: 'Fast walk / 快走', hasHands: false, duration: 1.12, loop: true },
  { id: 'Idle', group: 'locomotion', zh: '站立', en: 'Idle', label: 'Idle / 站立', hasHands: false, duration: 4.0, loop: true },

  // Stairs & Escalators (6)
  { id: 'StairsUp', group: 'vertical', zh: '上楼梯', en: 'Climb stairs (up)', label: 'Climb stairs (up) / 上楼梯', hasHands: false, baseClip: 'Walk', equip: 'stairs-up', duration: 5.2, loop: false, ik: 'stairs-up' },
  { id: 'StairsDown', group: 'vertical', zh: '下楼梯', en: 'Descend stairs (down)', label: 'Descend stairs (down) / 下楼梯', hasHands: false, baseClip: 'Walk', equip: 'stairs-down', duration: 5.2, loop: false, ik: 'stairs-down' },
  { id: 'Escalator', group: 'vertical', zh: '扶梯上行（右手）', en: 'Ride escalator (up, right)', label: 'Ride escalator (up, right) / 扶梯上行右手', hasHands: true, equip: 'escalator', duration: 10.0, loop: false },
  { id: 'EscalatorLeft', group: 'vertical', zh: '扶梯上行（左手）', en: 'Ride escalator (up, left)', label: 'Ride escalator (up, left) / 扶梯上行左手', hasHands: true, equip: 'escalator-left', duration: 10.0, loop: false },
  { id: 'EscalatorDown', group: 'vertical', zh: '扶梯下行（右手）', en: 'Ride escalator (down, right)', label: 'Ride escalator (down, right) / 扶梯下行右手', hasHands: true, baseClip: 'Escalator', equip: 'escalator-down', duration: 10.0, loop: false },
  { id: 'EscalatorDownLeft', group: 'vertical', zh: '扶梯下行（左手）', en: 'Ride escalator (down, left)', label: 'Ride escalator (down, left) / 扶梯下行左手', hasHands: true, baseClip: 'EscalatorLeft', equip: 'escalator-down-left', duration: 10.0, loop: false },

  // Passenger Activities (12)
  { id: 'Sit', group: 'activity', zh: '候车落座', en: 'Sit on bench', label: 'Sit on bench / 候车落座', hasHands: true, equip: 'sit', duration: 10.0, loop: false },
  { id: 'Shop', group: 'activity', zh: '逛店选购', en: 'Browse shelf', label: 'Browse shelf / 逛店选购', hasHands: true, equip: 'shop', duration: 9.0, loop: false },
  { id: 'Ticket', group: 'activity', zh: '购票机', en: 'Ticket machine', label: 'Ticket machine / 购票机', hasHands: true, equip: 'ticket', duration: 10.0, loop: false },
  { id: 'Vending', group: 'activity', zh: '自动售货机', en: 'Vending machine', label: 'Vending machine / 自动售货机', hasHands: true, equip: 'vending', duration: 10.0, loop: false },
  { id: 'QR', group: 'activity', zh: '扫码进闸', en: 'QR gate', label: 'QR gate / 扫码进闸', hasHands: true, equip: 'qr', duration: 8.0, loop: false },
  { id: 'Card', group: 'activity', zh: '刷卡进闸', en: 'Card gate', label: 'Card gate / 刷卡进闸', hasHands: true, equip: 'card', duration: 8.0, loop: false },
  { id: 'Lift', group: 'activity', zh: '乘电梯', en: 'Elevator', label: 'Elevator / 乘电梯', hasHands: true, equip: 'lift', duration: 9.0, loop: false },
  { id: 'Toilet', group: 'activity', zh: '如厕', en: 'Restroom', label: 'Restroom / 如厕', hasHands: true, equip: 'toilet', duration: 10.0, loop: false },
  { id: 'Wash', group: 'activity', zh: '洗手', en: 'Wash hands', label: 'Wash hands / 洗手', hasHands: true, equip: 'wash', duration: 10.0, loop: false },
  { id: 'Door', group: 'activity', zh: '推门', en: 'Open door', label: 'Open door / 推门', hasHands: true, equip: 'door', duration: 10.0, loop: false },
  { id: 'Wait', group: 'activity', zh: '站立等候', en: 'Wait', label: 'Wait / 站立等候', hasHands: true, duration: 12.0, loop: true },
  { id: 'Queue', group: 'activity', zh: '排队候车', en: 'Queue at PSD', label: 'Queue at PSD / 排队候车', hasHands: true, equip: 'queue', duration: 12.0, loop: true },

  // Staff Work Occupations (14 — exact parity with StationStaffWorkPoser.cs & staff-work.js)
  { id: 'StaffOffice', group: 'staff', zh: '员工：办公打字', en: 'Staff: Office desk', label: 'Staff: Office desk / 办公打字', hasHands: false, staffTask: 'office', baseClip: 'Sit', seated: true, typing: true, equip: 'desk', duration: 8.0, loop: true },
  { id: 'StaffScreeningDesk', group: 'staff', zh: '员工：安检机值机', en: 'Staff: Screening desk', label: 'Staff: Screening desk / 安检机值机', hasHands: false, staffTask: 'screeningDesk', baseClip: 'Sit', seated: true, typing: true, equip: 'desk-screening', duration: 8.0, loop: true },
  { id: 'StaffScanner', group: 'staff', zh: '员工：安检引导', en: 'Staff: Security scanner', label: 'Staff: Security scanner / 安检引导', hasHands: false, staffTask: 'scanner', baseClip: 'Wait', seated: false, equip: 'scanner', duration: 7.0, loop: true },
  { id: 'StaffDetector', group: 'staff', zh: '员工：安检门手检', en: 'Staff: Metal detector', label: 'Staff: Metal detector / 安检门手检', hasHands: false, staffTask: 'detector', baseClip: 'Wait', seated: false, equip: 'detector', duration: 7.0, loop: true },
  { id: 'StaffTicketBooth', group: 'staff', zh: '员工：售票亭窗口', en: 'Staff: Ticket booth', label: 'Staff: Ticket booth / 售票亭窗口', hasHands: false, staffTask: 'ticketBooth', baseClip: 'Sit', seated: true, typing: true, equip: 'ticket-booth', duration: 8.0, loop: true },
  { id: 'StaffHelpDesk', group: 'staff', zh: '员工：客服指引', en: 'Staff: Info / help desk', label: 'Staff: Info / help desk / 客服指引', hasHands: false, staffTask: 'helpDesk', baseClip: 'Sit', seated: true, typing: true, equip: 'help-desk', duration: 9.0, loop: true },
  { id: 'StaffDriver', group: 'staff', zh: '员工：列车驾驶', en: 'Staff: Train cab driver', label: 'Staff: Train cab driver / 列车驾驶', hasHands: false, staffTask: 'driver', baseClip: 'Sit', seated: true, duration: 9.0, loop: true },
  { id: 'StaffExpressDriver', group: 'staff', zh: '员工：快车驾驶', en: 'Staff: Express driver', label: 'Staff: Express driver / 快车驾驶', hasHands: false, staffTask: 'expressDriver', baseClip: 'Sit', seated: true, duration: 9.0, loop: true },
  { id: 'StaffCheckout', group: 'staff', zh: '员工：商铺收银', en: 'Staff: Store checkout', label: 'Staff: Store checkout / 商铺收银', hasHands: false, staffTask: 'checkout', baseClip: 'Wait', seated: false, equip: 'checkout', duration: 8.0, loop: true },
  { id: 'StaffCounter', group: 'staff', zh: '员工：柜台服务', en: 'Staff: Store counter', label: 'Staff: Store counter / 柜台服务', hasHands: false, staffTask: 'counter', baseClip: 'Wait', seated: false, equip: 'counter', duration: 8.0, loop: true },
  { id: 'StaffCabinet', group: 'staff', zh: '员工：配电柜检修', en: 'Staff: Electrical cabinet', label: 'Staff: Electrical cabinet / 配电柜检修', hasHands: false, staffTask: 'cabinet', baseClip: 'Wait', seated: false, equip: 'cabinet', duration: 9.0, loop: true },
  { id: 'StaffInspection', group: 'staff', zh: '员工：设备巡检', en: 'Staff: Equipment inspection', label: 'Staff: Equipment inspection / 设备巡检', hasHands: false, staffTask: 'inspection', baseClip: 'Wait', seated: false, equip: 'cabinet', duration: 9.0, loop: true },
  { id: 'StaffBin', group: 'staff', zh: '员工：保洁擦拭', en: 'Staff: Clean / empty bin', label: 'Staff: Clean / empty bin / 保洁擦拭', hasHands: false, staffTask: 'bin', baseClip: 'Wait', seated: false, equip: 'bin', duration: 5.0, loop: false },
  { id: 'StaffDoor', group: 'staff', zh: '员工：推门通行', en: 'Staff: Push staff door', label: 'Staff: Push staff door / 推门通行', hasHands: false, staffTask: 'door', baseClip: 'Wait', seated: false, equip: 'door', duration: 0.9, loop: false },
];

export const HAND_MODES = [
  { suffix: '', zh: '默认', en: 'Default', label: 'Default / 默认' },
  { suffix: '_Right', zh: '右手', en: 'Right hand', label: 'Right hand / 右手' },
  { suffix: '_Left', zh: '左手', en: 'Left hand', label: 'Left hand / 左手' },
];

export function localizedLabel(item) {
  if (!item) return '';
  return t(item.zh ?? item.label, item.en ?? item.label);
}

export function getActionById(id) {
  if (id === 'OfficeTyping') return ALL_ACTIONS.find(a => a.id === 'StaffOffice');
  return ALL_ACTIONS.find(a => a.id === id) ?? ALL_ACTIONS[0];
}

export function isMovingRootAction(id) {
  return (
    id === 'StairsUp' ||
    id === 'StairsDown' ||
    id === 'Escalator' ||
    id === 'EscalatorLeft' ||
    id === 'EscalatorDown' ||
    id === 'EscalatorDownLeft' ||
    id === 'QR' ||
    id === 'Card'
  );
}
