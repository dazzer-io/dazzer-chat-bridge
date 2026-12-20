// Message keys in the shape the WhatsApp library delivers them. Every id is invented (555 and 7946
// ranges) and assembled at run time, so no literal chat id sits in this repo.
//   - a one-to-one chat known by its private id arrives under its phone id, with the private id
//     as remoteJidAlt (and the other way round);
//   - a message with only a phone id carries no link to a private id;
//   - a group message names its sender both ways, and the sender's push name is not the group's name.
const AT = '@';
export const phone = (n) => `1415555${n}${AT}s.whatsapp.net`;
export const priv = (n) => `7946000${n}${AT}lid`;
export const group = (n) => `1203630555${n}${AT}g.us`;

export const RECORDED = {
  phone_with_private_alt: {
    key: { remoteJid: phone('0142'), remoteJidAlt: priv('0142'), fromMe: false, id: '3EB0AAAA0001' },
    messageTimestamp: 1767261600,
    pushName: 'Noa Example',
    message: { conversation: 'Can we move the pilot review to Thursday?' },
  },
  private_with_phone_alt: {
    key: { remoteJid: priv('0143'), remoteJidAlt: phone('0143'), fromMe: false, id: '3EB0AAAA0002' },
    messageTimestamp: 1767261660,
    pushName: 'Omer Example',
    message: { conversation: 'Invoice sent.' },
  },
  phone_only: {
    key: { remoteJid: phone('0144'), fromMe: false, id: '3EB0AAAA0003' },
    messageTimestamp: 1767261720,
    pushName: 'Lior Example',
    message: { conversation: 'Thanks.' },
  },
  group_first_seen: {
    key: { remoteJid: group('00001'), participant: priv('0145'), participantAlt: phone('0145'), fromMe: false, id: '3EB0AAAA0004' },
    messageTimestamp: 1767261780,
    pushName: 'Maya Example',
    message: { conversation: 'Agenda attached.' },
  },
};
