import createDOMPurify from 'dompurify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const NODE_PROPERTIES = [ 'childNodes', 'nextSibling', 'nodeName', 'nodeType', 'ownerDocument', 'parentNode' ];
const ELEMENT_PROPERTIES = [ 'attributes' ];

/**
 * Emulates Chrome < 43, where the accessors are not reachable from `Node.prototype` or `Element.prototype`,
 * by moving them to the prototypes of the derived interfaces.
 */
function hideAccessors(prototype: object, properties: string[], derived: object[]) {
    properties.forEach(property => {
        const descriptor = Object.getOwnPropertyDescriptor(prototype, property);
        if (!descriptor) throw new Error(`Missing native accessor: ${property}`);

        Reflect.deleteProperty(prototype, property);
        derived.forEach(target => {
            Object.defineProperty(target, property, descriptor);
        });
    });
}

/** DOMPurify looks up the accessors on creation, so a new instance is required for each environment. */
const sanitize = (html: string) => createDOMPurify(window).sanitize(html);

describe('domPrototypeAccessors', () => {
    beforeEach(() => {
        vi.resetModules();
    });

    it('should not replace native accessors', async () => {
        const nodeType = Object.getOwnPropertyDescriptor(Node.prototype, 'nodeType');
        const attributes = Object.getOwnPropertyDescriptor(Element.prototype, 'attributes');

        await import('./domPrototypeAccessors');

        expect(Object.getOwnPropertyDescriptor(Node.prototype, 'nodeType')).toEqual(nodeType);
        expect(Object.getOwnPropertyDescriptor(Element.prototype, 'attributes')).toEqual(attributes);
    });

    // NOTE: This permanently modifies the DOM prototypes, so it must be the last test in this file
    it('should allow DOMPurify to sanitize when prototype accessors are missing', async () => {
        const elements = [ HTMLElement.prototype, SVGElement.prototype ];
        hideAccessors(Element.prototype, ELEMENT_PROPERTIES, elements);
        hideAccessors(Node.prototype, NODE_PROPERTIES, [
            ...elements,
            Attr.prototype,
            CharacterData.prototype,
            Document.prototype,
            DocumentFragment.prototype,
            DocumentType.prototype
        ]);

        // Ensure the emulated environment reproduces the issue
        expect(() => sanitize('<b>bold</b>')).toThrow();

        await import('./domPrototypeAccessors');

        expect(sanitize('<b>bold</b><br>')).toBe('<b>bold</b><br>');
        expect(sanitize('<img src="x" onerror="alert(1)">')).toBe('<img src="x">');
        expect(sanitize('<script>alert(1)</script>ok')).toBe('ok');
        expect(sanitize('<a href="javascript:alert(1)">link</a>')).toBe('<a>link</a>');
    });
});
