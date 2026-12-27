import { msg } from '../studio-i18n.js';

// Canonical registry of ALL 36 human animations across Unity and Web:
//   - 4 locomotion clips (Idle, WalkSlow, Walk, WalkFast)
//   - 6 vertical circulation actions (StairsUp, StairsDown, Escalator Up/Down L/R)
//   - 12 station passenger activities (with Default / Right / Left hand modes -> 42 baked clips)
//   - 14 station staff work occupations (StationStaffWorkPoser + AnimeContactRig.Staff)
// Display labels live in `model/src/i18n/messages.js`.

export const ACTION_GROUPS = [
  { id: 'locomotion', msgKey: 'action_group_locomotion' },
  { id: 'vertical', msgKey: 'action_group_vertical' },
  { id: 'activity', msgKey: 'action_group_activity' },
  { id: 'staff', msgKey: 'action_group_staff' },
];

export const ALL_ACTIONS = [
  // Locomotion (4)
  { id: 'Walk', group: 'locomotion', hasHands: false, duration: 1.12, loop: true },
  { id: 'WalkSlow', group: 'locomotion', hasHands: false, duration: 1.12, loop: true },
  { id: 'WalkFast', group: 'locomotion', hasHands: false, duration: 1.12, loop: true },
  { id: 'Idle', group: 'locomotion', hasHands: false, duration: 4.0, loop: true },

  // Stairs & Escalators (6)
  { id: 'StairsUp', group: 'vertical', hasHands: false, baseClip: 'Walk', equip: 'stairs-up', duration: 5.2, loop: false, ik: 'stairs-up' },
  { id: 'StairsDown', group: 'vertical', hasHands: false, baseClip: 'Walk', equip: 'stairs-down', duration: 5.2, loop: false, ik: 'stairs-down' },
  { id: 'Escalator', group: 'vertical', hasHands: true, equip: 'escalator', duration: 10.0, loop: false },
  { id: 'EscalatorLeft', group: 'vertical', hasHands: true, equip: 'escalator-left', duration: 10.0, loop: false },
  { id: 'EscalatorDown', group: 'vertical', hasHands: true, baseClip: 'Escalator', equip: 'escalator-down', duration: 10.0, loop: false },
  { id: 'EscalatorDownLeft', group: 'vertical', hasHands: true, baseClip: 'EscalatorLeft', equip: 'escalator-down-left', duration: 10.0, loop: false },

  // Passenger Activities (12)
  { id: 'Sit', group: 'activity', hasHands: true, equip: 'sit', duration: 10.0, loop: false },
  { id: 'Shop', group: 'activity', hasHands: true, equip: 'shop', duration: 9.0, loop: false },
  { id: 'Ticket', group: 'activity', hasHands: true, equip: 'ticket', duration: 10.0, loop: false },
  { id: 'Vending', group: 'activity', hasHands: true, equip: 'vending', duration: 10.0, loop: false },
  { id: 'QR', group: 'activity', hasHands: true, equip: 'qr', duration: 8.0, loop: false },
  { id: 'Card', group: 'activity', hasHands: true, equip: 'card', duration: 8.0, loop: false },
  { id: 'Lift', group: 'activity', hasHands: true, equip: 'lift', duration: 9.0, loop: false },
  { id: 'Toilet', group: 'activity', hasHands: true, equip: 'toilet', duration: 10.0, loop: false },
  { id: 'Wash', group: 'activity', hasHands: true, equip: 'wash', duration: 10.0, loop: false },
  { id: 'Door', group: 'activity', hasHands: true, equip: 'door', duration: 10.0, loop: false },
  { id: 'Wait', group: 'activity', hasHands: true, duration: 12.0, loop: true },
  { id: 'Queue', group: 'activity', hasHands: true, equip: 'queue', duration: 12.0, loop: true },

  // Staff Work Occupations (14 — exact parity with StationStaffWorkPoser.cs & staff-work.js)
  { id: 'StaffOffice', group: 'staff', hasHands: false, staffTask: 'office', baseClip: 'Sit', seated: true, typing: true, equip: 'desk', duration: 8.0, loop: true },
  { id: 'StaffScreeningDesk', group: 'staff', hasHands: false, staffTask: 'screeningDesk', baseClip: 'Sit', seated: true, typing: true, equip: 'desk-screening', duration: 8.0, loop: true },
  { id: 'StaffScanner', group: 'staff', hasHands: false, staffTask: 'scanner', baseClip: 'Wait', seated: false, equip: 'scanner', duration: 7.0, loop: true },
  { id: 'StaffDetector', group: 'staff', hasHands: false, staffTask: 'detector', baseClip: 'Wait', seated: false, equip: 'detector', duration: 7.0, loop: true },
  { id: 'StaffTicketBooth', group: 'staff', hasHands: false, staffTask: 'ticketBooth', baseClip: 'Sit', seated: true, typing: true, equip: 'ticket-booth', duration: 8.0, loop: true },
  { id: 'StaffHelpDesk', group: 'staff', hasHands: false, staffTask: 'helpDesk', baseClip: 'Sit', seated: true, typing: true, equip: 'help-desk', duration: 9.0, loop: true },
  { id: 'StaffDriver', group: 'staff', hasHands: false, staffTask: 'driver', baseClip: 'Sit', seated: true, duration: 9.0, loop: true },
  { id: 'StaffExpressDriver', group: 'staff', hasHands: false, staffTask: 'expressDriver', baseClip: 'Sit', seated: true, duration: 9.0, loop: true },
  { id: 'StaffCheckout', group: 'staff', hasHands: false, staffTask: 'checkout', baseClip: 'Wait', seated: false, equip: 'checkout', duration: 8.0, loop: true },
  { id: 'StaffCounter', group: 'staff', hasHands: false, staffTask: 'counter', baseClip: 'Wait', seated: false, equip: 'counter', duration: 8.0, loop: true },
  { id: 'StaffCabinet', group: 'staff', hasHands: false, staffTask: 'cabinet', baseClip: 'Wait', seated: false, equip: 'cabinet', duration: 9.0, loop: true },
  { id: 'StaffInspection', group: 'staff', hasHands: false, staffTask: 'inspection', baseClip: 'Wait', seated: false, equip: 'cabinet', duration: 9.0, loop: true },
  { id: 'StaffBin', group: 'staff', hasHands: false, staffTask: 'bin', baseClip: 'Wait', seated: false, equip: 'bin', duration: 5.0, loop: false },
  { id: 'StaffDoor', group: 'staff', hasHands: false, staffTask: 'door', baseClip: 'Wait', seated: false, equip: 'door', duration: 0.9, loop: false },
];

export const HAND_MODES = [
  { suffix: '', msgKey: 'hand_mode_default' },
  { suffix: '_Right', msgKey: 'hand_mode_right' },
  { suffix: '_Left', msgKey: 'hand_mode_left' },
];

export function actionGroupLabel(grp) {
  return grp ? msg(grp.msgKey, null, grp.id) : '';
}

export function actionLabel(act) {
  return act ? msg(`action_${act.id}`, null, act.id) : '';
}

export function handModeLabel(mode) {
  return mode ? msg(mode.msgKey, null, mode.suffix) : '';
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
