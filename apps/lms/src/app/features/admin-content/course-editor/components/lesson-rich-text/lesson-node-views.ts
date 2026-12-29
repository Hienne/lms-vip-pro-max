import type { Node as ProseNode } from 'prosemirror-model';
import type { NodeView, NodeViewConstructor } from 'prosemirror-view';
import { lessonCaption } from './lesson-schema';

/** The address of the file is written on the element by `LessonImages`, not kept in the document. */
class ImageView implements NodeView {
  readonly dom: HTMLImageElement;

  constructor(
    private node: ProseNode,
    document: Document,
  ) {
    this.dom = document.createElement('img');
    this.dom.dataset['assetId'] = node.attrs['assetId'];
    this.dom.alt = node.attrs['alt'];
  }

  update(node: ProseNode): boolean {
    if (!node.sameMarkup(this.node)) return false;
    this.node = node;
    return true;
  }

  ignoreMutation(): boolean {
    return true;
  }
}

/** Shows the caption, which is an attribute: it is changed in the HTML mode. */
class TableView implements NodeView {
  readonly dom: HTMLTableElement;
  readonly contentDOM: HTMLElement;

  constructor(
    private node: ProseNode,
    document: Document,
  ) {
    this.dom = document.createElement('table');
    const caption = lessonCaption(node, document);
    if (caption) {
      caption.contentEditable = 'false';
      this.dom.append(caption);
    }
    this.contentDOM = document.createElement('tbody');
    this.dom.append(this.contentDOM);
  }

  update(node: ProseNode): boolean {
    if (!node.sameMarkup(this.node)) return false;
    this.node = node;
    return true;
  }
}

export function lessonNodeViews(
  document: Document,
): Record<string, NodeViewConstructor> {
  return {
    image: (node) => new ImageView(node, document),
    table: (node) => new TableView(node, document),
  };
}
