const snippets = [
  ['Help', 'help.getConfig', 'Read Telegram configuration'],
  ['Help', 'help.getNearestDc', 'Find your nearest Telegram DC'],
  ['Updates', 'updates.getState', 'Read the latest account PTS, QTS and date'],
  ['Updates', 'updates.getDifference', 'Read account changes from the specified state', { pts: 0, date: 1, qts: 0 }],
  ['Account', 'users.getUsers', 'Read your Telegram user profile', { id: [{ _: 'inputUserSelf' }] }],
  ['Account', 'account.getAuthorizations', 'List logged-in Telegram devices'],
  ['Messages', 'messages.getDialogs', 'List dialogs', { offset_date: 0, offset_id: 0, offset_peer: { _: 'inputPeerEmpty' }, limit: 50, hash: '0' }],
  ['Messages', 'messages.getHistory', 'Read Saved Messages history', { peer: { _: 'inputPeerSelf' }, offset_id: 0, offset_date: 0, add_offset: 0, limit: 50, max_id: 0, min_id: 0, hash: '0' }],
  ['Contacts', 'contacts.resolveUsername', 'Resolve a Telegram username', { username: 'telegram' }],
];
export const TL_SNIPPETS = snippets.map(([cat, name, desc, params = {}]) => ({
  cat, name, desc, code: JSON.stringify({ method: name, params }, null, 2),
}));
