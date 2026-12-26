// Canonical registry of ALL 36 human animations across Unity and Web:
//   - 4 locomotion clips (Idle, WalkSlow, Walk, WalkFast)
//   - 6 vertical circulation actions (StairsUp, StairsDown, Escalator Up/Down L/R)
//   - 12 station passenger activities (with Default / Right / Left hand modes -> 42 baked clips)
//   - 14 station staff work occupations (StationStaffWorkPoser + AnimeContactRig.Staff)

export const ACTION_GROUPS = [
  { id: 'locomotion', label: 'Locomotion / 步行与站立' },
  { id: 'vertical', label: 'Stairs & Escalators / 楼梯与扶梯' },
  { id: 'activity', label: 'Passenger Activities / 乘客设施交互' },
  { id: 'staff', label: 'Staff Work (14) / 员工岗位动作' },
];

export const ALL_ACTIONS = [
  // Locomotion (4)
  { id: 'Walk', group: 'locomotion', label: 'Medium walk / 行走', hasHands: false, duration: 1.12, loop: true },
  { id: 'WalkSlow', group: 'locomotion', label: 'Slow walk / 慢走', hasHands: false, duration: 1.12, loop: true },
  { id: 'WalkFast', group: 'locomotion', label: 'Fast walk / 快走', hasHands: false, duration: 1.12, loop: true },
  { id: 'Idle', group: 'locomotion', label: 'Idle / 站立', hasHands: false, duration: 4.0, loop: true },

  // Stairs & Escalators (6)
  { id: 'StairsUp', group: 'vertical', label: 'Climb stairs (up) / 上楼梯', hasHands: false, baseClip: 'Walk', equip: 'stairs-up', duration: 5.2, loop: false, ik: 'stairs-up' },
  { id: 'StairsDown', group: 'vertical', label: 'Descend stairs (down) / 下楼梯', hasHands: false, baseClip: 'Walk', equip: 'stairs-down', duration: 5.2, loop: false, ik: 'stairs-down' },
  { id: 'Escalator', group: 'vertical', label: 'Ride escalator (up, right) / 扶梯上行右手', hasHands: true, equip: 'escalator', duration: 10.0, loop: false },
  { id: 'EscalatorLeft', group: 'vertical', label: 'Ride escalator (up, left) / 扶梯上行左手', hasHands: true, equip: 'escalator-left', duration: 10.0, loop: false },
  { id: 'EscalatorDown', group: 'vertical', label: 'Ride escalator (down, right) / 扶梯下行右手', hasHands: true, baseClip: 'Escalator', equip: 'escalator-down', duration: 10.0, loop: false },
  { id: 'EscalatorDownLeft', group: 'vertical', label: 'Ride escalator (down, left) / 扶梯下行左手', hasHands: true, baseClip: 'EscalatorLeft', equip: 'escalator-down-left', duration: 10.0, loop: false },

  // Passenger Activities (12)
  { id: 'Sit', group: 'activity', label: 'Sit on bench / 候车落座', hasHands: true, equip: 'sit', duration: 10.0, loop: false },
  { id: 'Shop', group: 'activity', label: 'Browse shelf / 逛店选购', hasHands: true, equip: 'shop', duration: 9.0, loop: false },
  { id: 'Ticket', group: 'activity', label: 'Ticket machine / 购票机', hasHands: true, equip: 'ticket', duration: 10.0, loop: false },
  { id: 'Vending', group: 'activity', label: 'Vending machine / 自动售货机', hasHands: true, equip: 'vending', duration: 10.0, loop: false },
  { id: 'QR', group: 'activity', label: 'QR gate / 扫码进闸', hasHands: true, equip: 'qr', duration: 8.0, loop: false },
  { id: 'Card', group: 'activity', label: 'Card gate / 刷卡进闸', hasHands: true, equip: 'card', duration: 8.0, loop: false },
  { id: 'Lift', group: 'activity', label: 'Elevator / 乘电梯', hasHands: true, equip: 'lift', duration: 9.0, loop: false },
  { id: 'Toilet', group: 'activity', label: 'Restroom / 如厕', hasHands: true, equip: 'toilet', duration: 10.0, loop: false },
  { id: 'Wash', group: 'activity', label: 'Wash hands / 洗手', hasHands: true, equip: 'wash', duration: 10.0, loop: false },
  { id: 'Door', group: 'activity', label: 'Open door / 推门', hasHands: true, equip: 'door', duration: 10.0, loop: false },
  { id: 'Wait', group: 'activity', label: 'Wait / 站立等候', hasHands: true, duration: 12.0, loop: true },
  { id: 'Queue', group: 'activity', label: 'Queue at PSD / 排队候车', hasHands: true, equip: 'queue', duration: 12.0, loop: true },

  // Staff Work Occupations (14 — exact parity with StationStaffWorkPoser.cs & staff-work.js)
  { id: 'StaffOffice', group: 'staff', label: 'Staff: Office desk / 办公打字', hasHands: false, staffTask: 'office', baseClip: 'Sit', seated: true, typing: true, equip: 'desk', duration: 8.0, loop: true },
  { id: 'StaffScreeningDesk', group: 'staff', label: 'Staff: Screening desk / 安检机值机', hasHands: false, staffTask: 'screeningDesk', baseClip: 'Sit', seated: true, typing: true, equip: 'desk-screening', duration: 8.0, loop: true },
  { id: 'StaffScanner', group: 'staff', label: 'Staff: Security scanner / 安检引导', hasHands: false, staffTask: 'scanner', baseClip: 'Wait', seated: false, equip: 'scanner', duration: 7.0, loop: true },
  { id: 'StaffDetector', group: 'staff', label: 'Staff: Metal detector / 安检门手检', hasHands: false, staffTask: 'detector', baseClip: 'Wait', seated: false, equip: 'detector', duration: 7.0, loop: true },
  { id: 'StaffTicketBooth', group: 'staff', label: 'Staff: Ticket booth / 售票亭窗口', hasHands: false, staffTask: 'ticketBooth', baseClip: 'Sit', seated: true, typing: true, equip: 'ticket-booth', duration: 8.0, loop: true },
  { id: 'StaffHelpDesk', group: 'staff', label: 'Staff: Info / help desk / 客服指引', hasHands: false, staffTask: 'helpDesk', baseClip: 'Sit', seated: true, typing: true, equip: 'help-desk', duration: 9.0, loop: true },
  { id: 'StaffDriver', group: 'staff', label: 'Staff: Train cab driver / 列车驾驶', hasHands: false, staffTask: 'driver', baseClip: 'Sit', seated: true, duration: 9.0, loop: true },
  { id: 'StaffExpressDriver', group: 'staff', label: 'Staff: Express driver / 快车驾驶', hasHands: false, staffTask: 'expressDriver', baseClip: 'Sit', seated: true, duration: 9.0, loop: true },
  { id: 'StaffCheckout', group: 'staff', label: 'Staff: Store checkout / 商铺收银', hasHands: false, staffTask: 'checkout', baseClip: 'Wait', seated: false, equip: 'checkout', duration: 8.0, loop: true },
  { id: 'StaffCounter', group: 'staff', label: 'Staff: Store counter / 柜台服务', hasHands: false, staffTask: 'counter', baseClip: 'Wait', seated: false, equip: 'counter', duration: 8.0, loop: true },
  { id: 'StaffCabinet', group: 'staff', label: 'Staff: Electrical cabinet / 配电柜检修', hasHands: false, staffTask: 'cabinet', baseClip: 'Wait', seated: false, equip: 'cabinet', duration: 9.0, loop: true },
  { id: 'StaffInspection', group: 'staff', label: 'Staff: Equipment inspection / 设备巡检', hasHands: false, staffTask: 'inspection', baseClip: 'Wait', seated: false, equip: 'cabinet', duration: 9.0, loop: true },
  { id: 'StaffBin', group: 'staff', label: 'Staff: Clean / empty bin / 保洁擦拭', hasHands: false, staffTask: 'bin', baseClip: 'Wait', seated: false, equip: 'bin', duration: 5.0, loop: false },
  { id: 'StaffDoor', group: 'staff', label: 'Staff: Push staff door / 推门通行', hasHands: false, staffTask: 'door', baseClip: 'Wait', seated: false, equip: 'door', duration: 0.9, loop: false },
];

export const HAND_MODES = [
  { suffix: '', label: 'Default / 默认' },
  { suffix: '_Right', label: 'Right hand / 右手' },
  { suffix: '_Left', label: 'Left hand / 左手' },
];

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
