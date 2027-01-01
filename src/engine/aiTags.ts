import { extractTags } from '../utils/tagUtils';

/**
 * Models answer in JSON and sometimes forget to escape the quotes of a tag. The answer
 * then ends inside it: `Belüftung<x id=`. So they get tags with single quotes.
 */
const withSingleQuotes = (tag: string) => tag.replace(/"/g, "'");

export function tagsForAi(text: string): string {
  return text.replace(/<[a-zA-Z][^<>]*>/g, (tag) =>
    tag.includes("'") ? tag : withSingleQuotes(tag)
  );
}

/** Gives the tags of an answer the quotes they have in `original`. */
export function tagsFromAi(answer: string, original: string): string {
  let text = answer;
  for (const { tag } of extractTags(original)) {
    const sent = tagsForAi(tag);
    if (sent !== tag && !original.includes(sent)) text = text.replaceAll(sent, tag);
  }
  return text;
}

/** Whether an answer stops in the middle of a tag although `original` does not. */
export function isCutInTag(answer: string, original: string): boolean {
  const openTag = /<\/?[a-zA-Z][^<>]*$/;
  return openTag.test(answer) && !openTag.test(original);
}
