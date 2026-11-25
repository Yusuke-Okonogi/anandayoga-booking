// The part of a Google Calendar description that belongs to the booking system.
//
// Release B will write booking counts and member names between these markers.
// That text must NEVER reach the public site, so it is removed when a calendar
// event is imported (lessons.description is publicly readable) and once more in
// the public lesson API.
//
// Text without a marker is returned unchanged. Anything ambiguous (a missing or
// damaged marker) fails CLOSED: text is hidden rather than leaked.

export const MANAGED_BLOCK_BEGIN = '[[ANANDA-ROSTER-BLOCK-BEGIN]]';
export const MANAGED_BLOCK_END = '[[ANANDA-ROSTER-BLOCK-END]]';

const MARKER_HINT = 'anandarosterblock';

/** Letters only, so HTML tags, entities, full-width or inserted characters cannot hide a marker. */
function letters(text: string): string {
  return text
    .replace(/<[^>]*>/g, '')
    .replace(/&[a-z0-9#]+;/gi, '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
}

export function publicDescription(description: string | null | undefined): string {
  if (!description) return '';
  if (!letters(description).includes(MARKER_HINT)) return description;

  let rest = description;
  let result = '';
  for (;;) {
    const begin = rest.indexOf(MANAGED_BLOCK_BEGIN);
    const end = rest.indexOf(MANAGED_BLOCK_END);
    if (begin === -1) {
      if (end !== -1) return ''; // an end without its begin: cannot tell what is private
      result += rest;
      break;
    }
    if (end !== -1 && end < begin) return '';
    result += rest.slice(0, begin);
    if (end === -1) break; // unterminated: drop everything after the begin marker
    const inner = rest.slice(begin + MANAGED_BLOCK_BEGIN.length, end);
    if (inner.includes(MANAGED_BLOCK_BEGIN)) return ''; // nested / duplicated begin
    rest = rest.slice(end + MANAGED_BLOCK_END.length);
  }
  if (letters(result).includes(MARKER_HINT)) return ''; // a damaged marker is left
  return result.replace(/(?:\s|<br\s*\/?>)+$/i, '');
}
