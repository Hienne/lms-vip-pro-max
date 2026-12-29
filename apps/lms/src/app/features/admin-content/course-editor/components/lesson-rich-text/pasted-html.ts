/** The images a page put into the copied HTML itself, as files to upload. */
export function embeddedImages(html: string, document: Document): File[] {
  if (!html.includes('data:image/')) return [];
  const template = document.createElement('template');
  template.innerHTML = html;
  const files: File[] = [];
  for (const image of template.content.querySelectorAll('img')) {
    const match = image
      .getAttribute('src')
      ?.match(/^data:image\/(png|jpeg|webp);base64,([\s\S]+)$/i);
    if (!match) continue;
    try {
      const bytes = Uint8Array.from(atob(match[2]), (character) =>
        character.charCodeAt(0),
      );
      const type = match[1].toLowerCase();
      files.push(
        new File([bytes], `anh-dan-${files.length + 1}.${type}`, {
          type: `image/${type}`,
        }),
      );
    } catch {
      // Not valid base64: the rest of the paste is still useful.
    }
  }
  return files;
}

/** A script in the HTML source is an example of the lesson: it becomes a code block. */
export function scriptsAsCode(html: string, document: Document): string {
  const template = document.createElement('template');
  template.innerHTML = html;
  for (const script of template.content.querySelectorAll('script')) {
    const pre = document.createElement('pre');
    const code = document.createElement('code');
    code.textContent = script.outerHTML;
    pre.append(code);
    script.replaceWith(pre);
  }
  return template.innerHTML;
}
