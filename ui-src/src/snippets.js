// A and M1 are base64-encoded bytes. Replace all three fields with a fresh SRP proof.
const srpProof = { _: 'inputCheckPasswordSRP', srp_id: '0', A: '', M1: '' };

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
  ['Emoji & Stickers', 'messages.getStickerSet', 'Fetch the StaticEmoji pack by short name.', { stickerset: { _: 'inputStickerSetShortName', short_name: 'StaticEmoji' }, hash: 0 }, 'Get StaticEmoji'],
  ['Emoji & Stickers', 'messages.getStickerSet', 'Fetch inline animated emoji from the RestrictedEmoji pack.', { stickerset: { _: 'inputStickerSetShortName', short_name: 'RestrictedEmoji' }, hash: 0 }, 'Get RestrictedEmoji'],
  ['Emoji & Stickers', 'messages.getStickerSet', 'Fetch the AnimatedEmojies pack for emoji sent on their own.', { stickerset: { _: 'inputStickerSetAnimatedEmoji' }, hash: 0 }, 'Get AnimatedEmojies'],
  ['Emoji & Stickers', 'messages.getStickerSet', 'Fetch the extra animation effects for standalone emoji.', { stickerset: { _: 'inputStickerSetAnimatedEmojiAnimations' }, hash: 0 }, 'Get EmojiAnimations'],
  ['Emoji & Stickers', 'messages.getStickers', 'Find stickers matching a standard Unicode emoji, such as 😀.', { emoticon: '😀', hash: '0' }, 'Find stickers by standard emoji'],
  ['Emoji & Stickers', 'messages.getAllStickers', 'List the sticker sets installed for the signed-in account.', { hash: '0' }, 'Get installed sticker sets'],
  ['Two-step verification', 'account.getPassword', 'Read 2FA status, password hint and SRP challenge. No arguments.'],
  ['Two-step verification', 'auth.checkPassword', 'Finish a pending login with a fresh SRP proof. Supply srp_id as a decimal string and A and M1 as base64.', { password: srpProof }],
  ['Two-step verification', 'account.getPasswordSettings', 'Read password settings with a fresh SRP proof.', { password: srpProof }],
  ['Two-step verification', 'account.updatePasswordSettings', 'Change the recovery email with a fresh SRP proof and the new address. Telegram may require email confirmation.', { password: srpProof, new_settings: { _: 'account.passwordInputSettings', email: 'replace@example.invalid' } }],
  ['Two-step verification', 'account.getTmpPassword', 'Request a temporary password with a fresh SRP proof and a lifetime in seconds.', { password: srpProof, period: 300 }],
  ['Two-step verification', 'auth.requestPasswordRecovery', 'Send a recovery code to the configured email and return its masked address.'],
  ['Two-step verification', 'auth.checkRecoveryPassword', 'Validate a recovery code without completing password recovery.', { code: 'replace_with_recovery_code' }],
  ['Two-step verification', 'auth.recoverPassword', 'Complete password recovery with the code received by email.', { code: 'replace_with_recovery_code' }],
  ['Two-step verification', 'account.confirmPasswordEmail', 'Confirm a pending recovery email change using the email confirmation code.', { code: 'replace_with_email_confirmation_code' }],
  ['Two-step verification', 'account.resendPasswordEmail', 'Resend the confirmation code for a pending recovery email change.'],
  ['Two-step verification', 'account.cancelPasswordEmail', 'Cancel the pending recovery email confirmation.'],
  ['Two-step verification', 'account.resetPassword', 'Start a 2FA password reset or complete it when the waiting period has passed.'],
  ['Two-step verification', 'account.declinePasswordReset', 'Cancel a pending 2FA password reset.'],
];
export const TL_SNIPPETS = snippets.map(([cat, method, desc, params = {}, name = method]) => ({
  cat, name, desc, code: JSON.stringify({ method, params }, null, 2),
}));
