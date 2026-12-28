/**
 * Polyfill to expose DOM attributes as accessors on the interface prototypes.
 *
 * Legacy browsers (Chrome < 43) define DOM attributes on each instance instead of on the prototype.
 * DOMPurify 3 looks these getters up on the prototypes, and cannot sanitize any markup without them.
 *
 * The instance properties take precedence over the ones defined here, so reading the property from
 * the getter returns the native value.
 */
function exposeAccessors<T extends object>(prototype: T, properties: (keyof T)[]) {
    properties.forEach(property => {
        if (Object.getOwnPropertyDescriptor(prototype, property)?.get) return;

        try {
            Object.defineProperty(prototype, property, {
                configurable: true,
                enumerable: true,
                get: function (this: T) {
                    // Reading the property from the prototype itself would call this getter again
                    return this === prototype ? undefined : this[property];
                }
            });
        } catch (err) {
            console.warn(`[domPrototypeAccessors] failed to define '${String(property)}'`, err);
        }
    });
}

exposeAccessors(Node.prototype, [
    'childNodes',
    'nextSibling',
    'nodeName',
    'nodeType',
    'ownerDocument',
    'parentNode'
]);

exposeAccessors(Element.prototype, [ 'attributes' ]);

export {};
