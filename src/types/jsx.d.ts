import type { JSX as ReactJSX } from 'react'

/**
 * React 19 removed the global JSX namespace, but react-markdown 8 ships its own TypeScript
 * sources (lib/complex-types.ts) that still reference JSX.IntrinsicElements. skipLibCheck does
 * not skip those .ts files, so the namespace is aliased back to React's own types instead of
 * loosening the compiler configuration.
 */
declare global {
  namespace JSX {
    type Element = ReactJSX.Element
    type ElementClass = ReactJSX.ElementClass
    type ElementAttributesProperty = ReactJSX.ElementAttributesProperty
    type ElementChildrenAttribute = ReactJSX.ElementChildrenAttribute
    type LibraryManagedAttributes<C, P> = ReactJSX.LibraryManagedAttributes<C, P>
    type IntrinsicAttributes = ReactJSX.IntrinsicAttributes
    type IntrinsicClassAttributes<T> = ReactJSX.IntrinsicClassAttributes<T>
    type IntrinsicElements = ReactJSX.IntrinsicElements
  }
}
