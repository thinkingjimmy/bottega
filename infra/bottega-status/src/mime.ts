/**
 * [INPUT]: Plain text, a sender and a recipient.
 * [OUTPUT]: A MIME message for the send_email binding of Cloudflare.
 * [POS]: Keeps a mail library out of the Worker.
 * [PROTOCOL]: Update this header when making changes.
 */
export interface PlainMail {
  readonly fromName: string;
  readonly from: string;
  readonly to: string;
  readonly subject: string;
  readonly text: string;
}

const encoder = new TextEncoder();

function base64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/**
 * A header line that holds an encoded word is at most 76 characters long, "Subject: "
 * included. 39 bytes of text make a word of 64 characters.
 */
const BYTES_IN_ENCODED_WORD = 39;

/**
 * RFC 2047: a header with characters outside ASCII is sent as encoded words, folded onto
 * lines of their own. A word is cut between characters, never inside one.
 */
function headerText(text: string): string {
  const oneLine = text.replace(/[\r\n]+/g, " ");
  if (/^[\x20-\x7e]*$/.test(oneLine)) return oneLine;
  const words: string[] = [];
  let word: number[] = [];
  for (const character of oneLine) {
    const bytes = encoder.encode(character);
    if (word.length + bytes.length > BYTES_IN_ENCODED_WORD) {
      words.push(`=?UTF-8?B?${base64(Uint8Array.from(word))}?=`);
      word = [];
    }
    word.push(...bytes);
  }
  words.push(`=?UTF-8?B?${base64(Uint8Array.from(word))}?=`);
  return words.join("\r\n ");
}

/** A plain-text message in MIME form. The body is base64, so no line can be too long. */
export function mimeMessage(mail: PlainMail, at: Date, messageId: string): string {
  const body = base64(encoder.encode(mail.text.replace(/\r?\n/g, "\r\n"))).replace(
    /.{1,76}/g,
    "$&\r\n",
  );
  return [
    `From: ${headerText(mail.fromName)} <${mail.from}>`,
    `To: <${mail.to}>`,
    `Subject: ${headerText(mail.subject)}`,
    `Date: ${at.toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${messageId}@${mail.from.split("@")[1] ?? "localhost"}>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    body,
  ].join("\r\n");
}
