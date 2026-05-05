// Vnode._flags
/** Normal hydration that attaches to a DOM tree but does not diff it. */
var MODE_HYDRATE = 1 << 5;
/** Signifies this VNode suspended on the previous render */
var MODE_SUSPENDED = 1 << 7;
/** Indicates that this node needs to be inserted while patching children */
var INSERT_VNODE = 1 << 2;
/** Indicates a VNode has been matched with another VNode in the diff */
var MATCHED = 1 << 1;
/** Indicates that this vnode has been unmounted before indicating the loss of event listeners */
var FORCE_PROPS_REVALIDATE = 1 << 0;

// component._bits
/** Component is processing an exception */
var COMPONENT_PROCESSING_EXCEPTION = 1 << 0;
/** Component has a pending error */
var COMPONENT_PENDING_ERROR = 1 << 1;
/** Component should force update (skip shouldComponentUpdate) */
var COMPONENT_FORCE = 1 << 2;
/** Component is queued for update */
var COMPONENT_DIRTY = 1 << 3;

/** Reset all mode flags */
var RESET_MODE = ~(MODE_HYDRATE | MODE_SUSPENDED);
var SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
var XHTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';
var MATH_NAMESPACE = 'http://www.w3.org/1998/Math/MathML';
var NULL = null;
var UNDEFINED = undefined;
var EMPTY_OBJ = /** @type {any} */{};
var EMPTY_ARR = [];
var MATHML_TOKEN_ELEMENTS = /(mi|mn|mo|ms$|mte|msp)/;

var isArray = Array.isArray;
var slice = EMPTY_ARR.slice;
var assign = Object.assign;

/**
 * Remove a child node from its parent if attached.
 * @param {import('./internal').PreactElement | null} node The node to remove
 */
function removeNode(node) {
  if (node && node.parentNode) node.remove();
}

/**
 * Find the closest error boundary to a thrown error and call it
 * @param {object} error The thrown value
 * @param {import('../internal').VNode} vnode The vnode that threw the error that was caught (except
 * for unmounting when this parameter is the highest parent that was being
 * unmounted)
 * @param {import('../internal').VNode} [oldVNode]
 * @param {import('../internal').ErrorInfo} [errorInfo]
 */
function _catchError(error, vnode, oldVNode, errorInfo) {
  /** @type {import('../internal').Component} */
  var component, /** @type {import('../internal').ComponentType} */
    ctor, /** @type {number} */
    handled;
  for (; vnode = vnode._parent;) {
    if ((component = vnode._component) && !(component._bits & COMPONENT_PROCESSING_EXCEPTION)) {
      component._bits |= COMPONENT_FORCE;
      try {
        ctor = component.constructor;
        if (ctor && ctor.getDerivedStateFromError != NULL) {
          component.setState(ctor.getDerivedStateFromError(error));
          handled = component._bits & COMPONENT_DIRTY;
        }
        if (component.componentDidCatch != NULL) {
          component.componentDidCatch(error, errorInfo || {});
          handled = component._bits & COMPONENT_DIRTY;
        }

        // This is an error boundary. Mark it as having bailed out, and whether it was mid-hydration.
        if (handled) {
          component._bits |= COMPONENT_PENDING_ERROR;
          return;
        }
      } catch (e) {
        error = e;
      }
    }
  }

  // Reset rerender count to 0, so that the next render will not be skipped
  // when we leverage prefresh
  resetRenderCount();
  throw error;
}

/**
 * The `option` object can potentially contain callback functions
 * that are called during various stages of our renderer. This is the
 * foundation on which all our addons like `preact/debug`, `preact/compat`,
 * and `preact/hooks` are based on. See the `Options` type in `internal.d.ts`
 * for a full list of available option hooks (most editors/IDEs allow you to
 * ctrl+click or cmd+click on mac the type definition below).
 * @type {import('./internal').Options}
 */
var options = {
  _catchError: _catchError
};

var vnodeId = 0;

/**
 * Create an virtual node (used for JSX)
 * @param {import('./internal').VNode["type"]} type The node name or Component constructor for this
 * virtual node
 * @param {object | null | undefined} [props] The properties of the virtual node
 * @param {Array<import('.').ComponentChildren>} [children] The children of the
 * virtual node
 * @returns {import('./internal').VNode}
 */
function createElement(type, props, children) {
  var normalizedProps = {},
    key,
    ref,
    i;
  for (i in props) {
    if (i == 'key') key = props[i];else if (i == 'ref' && typeof type != 'function') ref = props[i];else normalizedProps[i] = props[i];
  }
  if (arguments.length > 2) {
    normalizedProps.children = arguments.length > 3 ? slice.call(arguments, 2) : children;
  }
  return createVNode(type, normalizedProps, key, ref, NULL);
}

/**
 * Create a VNode (used internally by Preact)
 * @param {import('./internal').VNode["type"]} type The node name or Component
 * Constructor for this virtual node
 * @param {object | string | number | null} props The properties of this virtual node.
 * If this virtual node represents a text node, this is the text of the node (string or number).
 * @param {string | number | null} key The key for this virtual node, used when
 * diffing it against its children
 * @param {import('./internal').VNode["ref"]} ref The ref property that will
 * receive a reference to its created child
 * @returns {import('./internal').VNode}
 */
function createVNode(type, props, key, ref, original) {
  // V8 seems to be better at detecting type shapes if the object is allocated from the same call site
  // Do not inline into createElement and coerceToVNode!
  /** @type {import('./internal').VNode} */
  var vnode = {
    type: type,
    props: props,
    key: key,
    ref: ref,
    _children: NULL,
    _parent: NULL,
    _depth: 0,
    _dom: NULL,
    _component: NULL,
    constructor: UNDEFINED,
    _original: original == NULL ? ++vnodeId : original,
    _index: -1,
    _flags: 0
  };

  // Only invoke the vnode hook if this was *not* a direct copy:
  if (original == NULL && options.vnode != NULL) options.vnode(vnode);
  return vnode;
}
function createRef() {
  return {
    current: NULL
  };
}
function Fragment(props) {
  return props.children;
}

/**
 * Check if a the argument is a valid Preact VNode.
 * @param {*} vnode
 * @returns {vnode is VNode}
 */
var isValidElement = function isValidElement(vnode) {
  return vnode != NULL && vnode.constructor === UNDEFINED;
};

/**
 * Base Component class. Provides `setState()` and `forceUpdate()`, which
 * trigger rendering
 * @param {object} props The initial component props
 * @param {object} context The initial context from parent components'
 * getChildContext
 */
function BaseComponent(props, context) {
  this.props = props;
  this.context = context;
  this._bits = 0;
}

/**
 * Update component state and schedule a re-render.
 * @this {import('./internal').Component}
 * @param {object | ((s: object, p: object) => object)} update A hash of state
 * properties to update with new values or a function that given the current
 * state and props returns a new partial state
 * @param {() => void} [callback] A function to be called once component state is
 * updated
 */
BaseComponent.prototype.setState = function (update, callback) {
  // only clone state when copying to nextState the first time.
  var s;
  if (this._nextState != NULL && this._nextState != this.state) {
    s = this._nextState;
  } else {
    s = this._nextState = assign({}, this.state);
  }
  if (typeof update == 'function') {
    // Some libraries like `immer` mark the current state as readonly,
    // preventing us from mutating it, so we need to clone it. See #2716
    update = update(assign({}, s), this.props);
  }
  if (update) {
    assign(s, update);
  } else {
    return;
  }
  if (this._vnode) {
    if (callback) {
      this._stateCallbacks.push(callback);
    }
    enqueueRender(this);
  }
};

/**
 * Immediately perform a synchronous re-render of the component
 * @this {import('./internal').Component}
 * @param {() => void} [callback] A function to be called after component is
 * re-rendered
 */
BaseComponent.prototype.forceUpdate = function (callback) {
  if (this._vnode) {
    // Set render mode so that we can differentiate where the render request
    // is coming from. We need this because forceUpdate should never call
    // shouldComponentUpdate
    this._bits |= COMPONENT_FORCE;
    if (callback) this._renderCallbacks.push(callback);
    enqueueRender(this);
  }
};

/**
 * Accepts `props` and `state`, and returns a new Virtual DOM tree to build.
 * Virtual DOM is generally constructed via [JSX](https://jasonformat.com/wtf-is-jsx).
 * @param {object} props Props (eg: JSX attributes) received from parent
 * element/component
 * @param {object} state The component's current state
 * @param {object} context Context object, as returned by the nearest
 * ancestor's `getChildContext()`
 * @returns {ComponentChildren | void}
 */
BaseComponent.prototype.render = Fragment;

/**
 * @param {import('./internal').VNode} vnode
 * @param {number | null} [childIndex]
 */
function getDomSibling(vnode, childIndex) {
  if (childIndex == NULL) {
    // Use childIndex==null as a signal to resume the search from the vnode's sibling
    return vnode._parent ? getDomSibling(vnode._parent, vnode._index + 1) : NULL;
  }
  var sibling;
  for (; childIndex < vnode._children.length; childIndex++) {
    sibling = vnode._children[childIndex];
    if (sibling != NULL && sibling._dom != NULL) {
      // Since updateParentDomPointers keeps _dom pointer correct,
      // we can rely on _dom to tell us if this subtree contains a
      // rendered DOM node, and what the first rendered DOM node is
      return sibling._dom;
    }
  }

  // If we get here, we have not found a DOM node in this vnode's children.
  // We must resume from this vnode's sibling (in it's parent _children array)
  // Only climb up and search the parent if we aren't searching through a DOM
  // VNode (meaning we reached the DOM parent of the original vnode that began
  // the search)
  return typeof vnode.type == 'function' ? getDomSibling(vnode) : NULL;
}

/**
 * Trigger in-place re-rendering of a component.
 * @param {import('./internal').Component} component The component to rerender
 */
function renderComponent(component) {
  var oldVNode = component._vnode,
    oldDom = oldVNode._dom,
    commitQueue = [],
    refQueue = [];
  var parentDom = component._parentDom;
  if (parentDom) {
    var newVNode = assign({}, oldVNode);
    newVNode._original = oldVNode._original + 1;
    if (options.vnode) options.vnode(newVNode);
    diff(parentDom, newVNode, oldVNode, component._globalContext, parentDom.namespaceURI, oldVNode._flags & MODE_HYDRATE ? [oldDom] : NULL, commitQueue, oldDom == NULL ? getDomSibling(oldVNode) : oldDom, !!(oldVNode._flags & MODE_HYDRATE), refQueue, parentDom.ownerDocument);
    newVNode._original = oldVNode._original;
    newVNode._parent._children[newVNode._index] = newVNode;
    commitRoot(commitQueue, newVNode, refQueue);
    oldVNode._parent = oldVNode._dom = NULL;
    if (newVNode._dom != oldDom) {
      updateParentDomPointers(newVNode);
    }
  }
}

/**
 * @param {import('./internal').VNode} vnode
 */
function updateParentDomPointers(vnode) {
  if ((vnode = vnode._parent) != NULL && vnode._component != NULL) {
    vnode._dom = NULL;
    vnode._children.some(function (child) {
      if (child != NULL && child._dom != NULL) {
        return vnode._dom = child._dom;
      }
    });
    return updateParentDomPointers(vnode);
  }
}

/**
 * The render queue
 * @type {Array<import('./internal').Component>}
 */
var rerenderQueue = [];

/*
 * The value of `Component.debounce` must asynchronously invoke the passed in callback. It is
 * important that contributors to Preact can consistently reason about what calls to `setState`, etc.
 * do, and when their effects will be applied. See the links below for some further reading on designing
 * asynchronous APIs.
 * * [Designing APIs for Asynchrony](https://blog.izs.me/2013/08/designing-apis-for-asynchrony)
 * * [Callbacks synchronous and asynchronous](https://blog.ometer.com/2011/07/24/callbacks-synchronous-and-asynchronous/)
 */

var prevDebounce,
  rerenderCount = 0;
function resetRenderCount() {
  rerenderCount = 0;
}

/**
 * Enqueue a rerender of a component
 * @param {import('./internal').Component} c The component to rerender
 */
function enqueueRender(c) {
  if (!(c._bits & COMPONENT_DIRTY) && (c._bits |= COMPONENT_DIRTY) && rerenderQueue.push(c) && !rerenderCount++ || prevDebounce != options.debounceRendering) {
    prevDebounce = options.debounceRendering;
    (prevDebounce || queueMicrotask)(process);
  }
}

/**
 * @param {import('./internal').Component} a
 * @param {import('./internal').Component} b
 */
var depthSort = function depthSort(a, b) {
  return a._vnode._depth - b._vnode._depth;
};

/** Flush the render queue by rerendering all queued components */
function process() {
  try {
    var c,
      l = 1;

    // Don't update `renderCount` yet. Keep its value non-zero to prevent unnecessary
    // process() calls from getting scheduled while `queue` is still being consumed.
    while (rerenderQueue.length) {
      // Keep the rerender queue sorted by (depth, insertion order). The queue
      // will initially be sorted on the first iteration only if it has more than 1 item.
      //
      // New items can be added to the queue e.g. when rerendering a provider, so we want to
      // keep the order from top to bottom with those new items so we can handle them in a
      // single pass
      if (rerenderQueue.length > l) {
        rerenderQueue.sort(depthSort);
      }
      c = rerenderQueue.shift();
      l = rerenderQueue.length;
      if (c._bits & COMPONENT_DIRTY) {
        renderComponent(c);
      }
    }
  } finally {
    rerenderQueue.length = rerenderCount = 0;
  }
}

/**
 * @typedef {import('../internal').ComponentChildren} ComponentChildren
 * @typedef {import('../internal').Component} Component
 * @typedef {import('../internal').PreactElement} PreactElement
 * @typedef {import('../internal').VNode} VNode
 */

/**
 * Diff the children of a virtual node
 * @param {PreactElement} parentDom The DOM element whose children are being
 * diffed
 * @param {ComponentChildren[]} renderResult
 * @param {VNode} newParentVNode The new virtual node whose children should be
 * diff'ed against oldParentVNode
 * @param {VNode} oldParentVNode The old virtual node whose children should be
 * diff'ed against newParentVNode
 * @param {object} globalContext The current context object - modified by
 * getChildContext
 * @param {string} namespace Current namespace of the DOM node (HTML, SVG, or MathML)
 * @param {Array<PreactElement>} excessDomChildren
 * @param {Array<Component>} commitQueue List of components which have callbacks
 * to invoke in commitRoot
 * @param {PreactElement} oldDom The current attached DOM element any new dom
 * elements should be placed around. Likely `null` on first render (except when
 * hydrating). Can be a sibling DOM element when diffing Fragments that have
 * siblings. In most cases, it starts out as `oldChildren[0]._dom`.
 * @param {boolean} isHydrating Whether or not we are in hydration
 * @param {any[]} refQueue an array of elements needed to invoke refs
 * @param {Document} doc The document object to use for creating elements
 * @returns {PreactElement} The next sibling DOM element to insert new elements
 */
function diffChildren(parentDom, renderResult, newParentVNode, oldParentVNode, globalContext, namespace, excessDomChildren, commitQueue, oldDom, isHydrating, refQueue, doc) {
  var i, /** @type {VNode} */
    oldVNode, /** @type {VNode} */
    childVNode, /** @type {PreactElement} */
    newDom, /** @type {PreactElement} */
    firstChildDom;

  // This is a compression of oldParentVNode!=null && oldParentVNode != EMPTY_OBJ && oldParentVNode._children || EMPTY_ARR
  // as EMPTY_OBJ._children should be `undefined`.
  /** @type {VNode[]} */
  var oldChildren = oldParentVNode && oldParentVNode._children || EMPTY_ARR;
  var newChildrenLength = renderResult.length;
  oldDom = constructNewChildrenArray(newParentVNode, renderResult, oldChildren, oldDom, newChildrenLength);
  for (i = 0; i < newChildrenLength; i++) {
    childVNode = newParentVNode._children[i];
    if (childVNode == NULL) continue;

    // At this point, constructNewChildrenArray has assigned _index to be the
    // matchingIndex for this VNode's oldVNode (or -1 if there is no oldVNode).
    oldVNode = childVNode._index != -1 && oldChildren[childVNode._index] || EMPTY_OBJ;

    // Update childVNode._index to its final index
    childVNode._index = i;

    // Morph the old element into the new one, but don't append it to the dom yet
    var result = diff(parentDom, childVNode, oldVNode, globalContext, namespace, excessDomChildren, commitQueue, oldDom, isHydrating, refQueue, doc);

    // Adjust DOM nodes
    newDom = childVNode._dom;
    if (childVNode.ref && oldVNode.ref != childVNode.ref) {
      if (oldVNode.ref) {
        applyRef(oldVNode.ref, NULL, childVNode);
      }
      refQueue.push(childVNode.ref, childVNode._component || newDom, childVNode);
    }
    if (firstChildDom == NULL && newDom != NULL) {
      firstChildDom = newDom;
    }
    var shouldPlace = childVNode._flags & INSERT_VNODE;
    if (shouldPlace || oldVNode._children === childVNode._children) {
      oldDom = insert(childVNode, oldDom, parentDom, shouldPlace);
    } else if (typeof childVNode.type == 'function' && result !== UNDEFINED) {
      oldDom = result;
    } else if (newDom) {
      oldDom = newDom.nextSibling;
    }

    // Unset diffing flags
    childVNode._flags &= ~(INSERT_VNODE | MATCHED);
  }
  newParentVNode._dom = firstChildDom;
  return oldDom;
}

/**
 * @param {VNode} newParentVNode
 * @param {ComponentChildren[]} renderResult
 * @param {VNode[]} oldChildren
 */
function constructNewChildrenArray(newParentVNode, renderResult, oldChildren, oldDom, newChildrenLength) {
  /** @type {number} */
  var i;
  /** @type {VNode} */
  var childVNode;
  /** @type {VNode} */
  var oldVNode;
  var oldChildrenLength = oldChildren.length,
    remainingOldChildren = oldChildrenLength;
  var skew = 0;
  newParentVNode._children = new Array(newChildrenLength);
  for (i = 0; i < newChildrenLength; i++) {
    // @ts-expect-error We are reusing the childVNode variable to hold both the
    // pre and post normalized childVNode
    childVNode = renderResult[i];
    if (childVNode == NULL || typeof childVNode == 'boolean' || typeof childVNode == 'function') {
      newParentVNode._children[i] = NULL;
      continue;
    }
    // If this newVNode is being reused (e.g. <div>{reuse}{reuse}</div>) in the same diff,
    // or we are rendering a component (e.g. setState) copy the oldVNodes so it can have
    // it's own DOM & etc. pointers
    else if (typeof childVNode == 'string' || typeof childVNode == 'number' ||
    // eslint-disable-next-line valid-typeof
    typeof childVNode == 'bigint' || childVNode.constructor == String) {
      childVNode = newParentVNode._children[i] = createVNode(NULL, childVNode, NULL, NULL, NULL);
    } else if (isArray(childVNode)) {
      childVNode = newParentVNode._children[i] = createVNode(Fragment, {
        children: childVNode
      }, NULL, NULL, NULL);
    } else if (childVNode.constructor === UNDEFINED && childVNode._depth > 0) {
      // VNode is already in use, clone it. This can happen in the following
      // scenario:
      //   const reuse = <div />
      //   <div>{reuse}<span />{reuse}</div>
      childVNode = newParentVNode._children[i] = createVNode(childVNode.type, childVNode.props, childVNode.key, childVNode.ref ? childVNode.ref : NULL, childVNode._original);
    } else {
      newParentVNode._children[i] = childVNode;
    }
    var skewedIndex = i + skew;
    childVNode._parent = newParentVNode;
    childVNode._depth = newParentVNode._depth + 1;

    // Temporarily store the matchingIndex on the _index property so we can pull
    // out the oldVNode in diffChildren. We'll override this to the VNode's
    // final index after using this property to get the oldVNode
    var matchingIndex = childVNode._index = findMatchingIndex(childVNode, oldChildren, skewedIndex, remainingOldChildren);
    oldVNode = NULL;
    if (matchingIndex != -1) {
      oldVNode = oldChildren[matchingIndex];
      remainingOldChildren--;
      if (oldVNode) {
        oldVNode._flags |= MATCHED;
      }
    }

    // Here, we define isMounting for the purposes of the skew diffing
    // algorithm. Nodes that are unsuspending are considered mounting and we detect
    // this by checking if oldVNode._original == null
    if (oldVNode == NULL || oldVNode._original == NULL) {
      if (matchingIndex == -1) {
        // When the array of children is growing we need to decrease the skew
        // as we are adding a new element to the array.
        // Example:
        // [1, 2, 3] --> [0, 1, 2, 3]
        // oldChildren   newChildren
        //
        // The new element is at index 0, so our skew is 0,
        // we need to decrease the skew as we are adding a new element.
        // The decrease will cause us to compare the element at position 1
        // with value 1 with the element at position 0 with value 0.
        //
        // A linear concept is applied when the array is shrinking,
        // if the length is unchanged we can assume that no skew
        // changes are needed.
        if (newChildrenLength > oldChildrenLength) {
          skew--;
        } else if (newChildrenLength < oldChildrenLength) {
          skew++;
        }
      }

      // If we are mounting a DOM VNode, mark it for insertion
      if (typeof childVNode.type != 'function') {
        childVNode._flags |= INSERT_VNODE;
      }
    } else if (matchingIndex != skewedIndex) {
      // When we move elements around i.e. [0, 1, 2] --> [1, 0, 2]
      // --> we diff 1, we find it at position 1 while our skewed index is 0 and our skew is 0
      //     we set the skew to 1 as we found an offset.
      // --> we diff 0, we find it at position 0 while our skewed index is at 2 and our skew is 1
      //     this makes us increase the skew again.
      // --> we diff 2, we find it at position 2 while our skewed index is at 4 and our skew is 2
      //
      // this becomes an optimization question where currently we see a 1 element offset as an insertion
      // or deletion i.e. we optimize for [0, 1, 2] --> [9, 0, 1, 2]
      // while a more than 1 offset we see as a swap.
      // We could probably build heuristics for having an optimized course of action here as well, but
      // might go at the cost of some bytes.
      //
      // If we wanted to optimize for i.e. only swaps we'd just do the last two code-branches and have
      // only the first item be a re-scouting and all the others fall in their skewed counter-part.
      // We could also further optimize for swaps
      if (matchingIndex == skewedIndex - 1) {
        skew--;
      } else if (matchingIndex == skewedIndex + 1) {
        skew++;
      } else {
        if (matchingIndex > skewedIndex) {
          skew--;
        } else {
          skew++;
        }

        // Move this VNode's DOM if the original index (matchingIndex) doesn't
        // match the new skew index (i + new skew)
        // In the former two branches we know that it matches after skewing
        childVNode._flags |= INSERT_VNODE;
      }
    }
  }

  // Remove remaining oldChildren if there are any. Loop forwards so that as we
  // unmount DOM from the beginning of the oldChildren, we can adjust oldDom to
  // point to the next child, which needs to be the first DOM node that won't be
  // unmounted.
  if (remainingOldChildren) {
    for (i = 0; i < oldChildrenLength; i++) {
      oldVNode = oldChildren[i];
      if (oldVNode != NULL && (oldVNode._flags & MATCHED) == 0) {
        if (oldVNode._dom == oldDom) {
          oldDom = getDomSibling(oldVNode);
        }
        unmount(oldVNode, oldVNode);
      }
    }
  }
  return oldDom;
}

/**
 * @param {VNode} parentVNode
 * @param {PreactElement} oldDom
 * @param {PreactElement} parentDom
 * @param {number} shouldPlace
 * @returns {PreactElement}
 */
function insert(parentVNode, oldDom, parentDom, shouldPlace) {
  // Note: VNodes in nested suspended trees may be missing _children.
  if (typeof parentVNode.type == 'function') {
    var children = parentVNode._children;
    for (var i = 0; children && i < children.length; i++) {
      if (children[i]) {
        // If we enter this code path on sCU bailout, where we copy
        // oldVNode._children to newVNode._children, we need to update the old
        // children's _parent pointer to point to the newVNode (parentVNode
        // here).
        children[i]._parent = parentVNode;
        oldDom = insert(children[i], oldDom, parentDom, shouldPlace);
      }
    }
    return oldDom;
  } else if (parentVNode._dom != oldDom) {
    if (shouldPlace) {
      if (oldDom && parentVNode.type && !oldDom.parentNode) {
        oldDom = getDomSibling(parentVNode);
      }
      parentDom.insertBefore(parentVNode._dom, oldDom || NULL);
    }
    oldDom = parentVNode._dom;
  }
  do {
    oldDom = oldDom && oldDom.nextSibling;
  } while (oldDom != NULL && oldDom.nodeType == 8);
  return oldDom;
}

/**
 * Flatten and loop through the children of a virtual node
 * @param {ComponentChildren} children The unflattened children of a virtual
 * node
 * @returns {VNode[]}
 */
function toChildArray(children, out) {
  out = out || [];
  if (children == NULL || typeof children == 'boolean') ; else if (isArray(children)) {
    children.some(function (child) {
      toChildArray(child, out);
    });
  } else {
    out.push(children);
  }
  return out;
}

/**
 * @param {VNode} childVNode
 * @param {VNode[]} oldChildren
 * @param {number} skewedIndex
 * @param {number} remainingOldChildren
 * @returns {number}
 */
function findMatchingIndex(childVNode, oldChildren, skewedIndex, remainingOldChildren) {
  var key = childVNode.key;
  var type = childVNode.type;
  var oldVNode = oldChildren[skewedIndex];
  var matched = oldVNode != NULL && (oldVNode._flags & MATCHED) == 0;

  // We only need to perform a search if there are more children
  // (remainingOldChildren) to search. However, if the oldVNode we just looked
  // at skewedIndex was not already used in this diff, then there must be at
  // least 1 other (so greater than 1) remainingOldChildren to attempt to match
  // against. So the following condition checks that ensuring
  // remainingOldChildren > 1 if the oldVNode is not already used/matched. Else
  // if the oldVNode was null or matched, then there could needs to be at least
  // 1 (aka `remainingOldChildren > 0`) children to find and compare against.
  //
  // If there is an unkeyed functional VNode, that isn't a built-in like our Fragment,
  // we should not search as we risk re-using state of an unrelated VNode. (reverted for now)
  var shouldSearch =
  // (typeof type != 'function' || type === Fragment || key) &&
  remainingOldChildren > (matched ? 1 : 0);
  if (oldVNode === NULL && key == null || matched && key == oldVNode.key && type == oldVNode.type) {
    return skewedIndex;
  } else if (shouldSearch) {
    var x = skewedIndex - 1;
    var y = skewedIndex + 1;
    while (x >= 0 || y < oldChildren.length) {
      var childIndex = x >= 0 ? x-- : y++;
      oldVNode = oldChildren[childIndex];
      if (oldVNode != NULL && (oldVNode._flags & MATCHED) == 0 && key == oldVNode.key && type == oldVNode.type) {
        return childIndex;
      }
    }
  }
  return -1;
}

function setStyle(style, key, value) {
  if (key[0] == '-') {
    style.setProperty(key, value == NULL ? '' : value);
  } else if (value == NULL) {
    style[key] = '';
  } else {
    style[key] = value;
  }
}
var CAPTURE_REGEX = /(PointerCapture)$|Capture$/i;

// A logical clock to solve issues like https://github.com/preactjs/preact/issues/3927.
// When the DOM performs an event it leaves micro-ticks in between bubbling up which means that
// an event can trigger on a newly reated DOM-node while the event bubbles up.
//
// Originally inspired by Vue
// (https://github.com/vuejs/core/blob/caeb8a68811a1b0f79/packages/runtime-dom/src/modules/events.ts#L90-L101),
// but modified to use a logical clock instead of Date.now() in case event handlers get attached
// and events get dispatched during the same millisecond.
//
// The clock is incremented after each new event dispatch. This allows 1 000 000 new events
// per second for over 280 years before the value reaches Number.MAX_SAFE_INTEGER (2**53 - 1).
var eventClock = 0;

/**
 * Set a property value on a DOM node
 * @param {import('../internal').PreactElement} dom The DOM node to modify
 * @param {string} name The name of the property to set
 * @param {*} value The value to set the property to
 * @param {*} oldValue The old value the property had
 * @param {string} namespace Whether or not this DOM node is an SVG node or not
 */
function setProperty(dom, name, value, oldValue, namespace) {
  var useCapture;
  o: if (name == 'style') {
    if (typeof value == 'string') {
      dom.style.cssText = value;
    } else {
      if (typeof oldValue == 'string') {
        dom.style.cssText = oldValue = '';
      }
      if (oldValue) {
        for (name in oldValue) {
          if (!(value && name in value)) {
            setStyle(dom.style, name, '');
          }
        }
      }
      if (value) {
        for (name in value) {
          if (!oldValue || value[name] != oldValue[name]) {
            setStyle(dom.style, name, value[name]);
          }
        }
      }
    }
  }
  // Benchmark for comparison: https://esbench.com/bench/574c954bdb965b9a00965ac6
  else if (name[0] == 'o' && name[1] == 'n') {
    useCapture = name != (name = name.replace(CAPTURE_REGEX, '$1'));

    // Infer correct casing for DOM built-in events:
    name = name.slice(2).toLowerCase();
    if (!dom._listeners) dom._listeners = {};
    dom._listeners[name + useCapture] = value;
    if (value) {
      if (!oldValue) {
        value._attached = eventClock;
        dom.addEventListener(name, useCapture ? eventProxyCapture : eventProxy, useCapture);
      } else {
        value._attached = oldValue._attached;
      }
    } else {
      dom.removeEventListener(name, useCapture ? eventProxyCapture : eventProxy, useCapture);
    }
  } else {
    if (namespace == SVG_NAMESPACE) {
      // Normalize incorrect prop usage for SVG:
      // - xlink:href / xlinkHref --> href (xlink:href was removed from SVG and isn't needed)
      // - className --> class
      name = name.replace(/xlink(H|:h)/, 'h').replace(/sName$/, 's');
    } else if (name != 'width' && name != 'height' && name != 'href' && name != 'list' && name != 'form' &&
    // Default value in browsers is `-1` and an empty string is
    // cast to `0` instead
    name != 'tabIndex' && name != 'download' && name != 'rowSpan' && name != 'colSpan' && name != 'role' && name != 'popover' && name in dom) {
      try {
        dom[name] = value == NULL ? '' : value;
        // labelled break is 1b smaller here than a return statement (sorry)
        break o;
      } catch (e) {}
    }

    // aria- and data- attributes have no boolean representation.
    // A `false` value is different from the attribute not being
    // present, so we can't remove it. For non-boolean aria
    // attributes we could treat false as a removal, but the
    // amount of exceptions would cost too many bytes. On top of
    // that other frameworks generally stringify `false`.

    if (typeof value == 'function') ; else if (value != NULL && (value !== false || name[4] == '-')) {
      dom.setAttribute(name, name == 'popover' && value == true ? '' : value);
    } else {
      dom.removeAttribute(name);
    }
  }
}

/**
 * Create an event proxy function.
 * @param {boolean} useCapture Is the event handler for the capture phase.
 * @private
 */
function createEventProxy(useCapture) {
  /**
   * Proxy an event to hooked event handlers
   * @param {import('../internal').PreactEvent} e The event object from the browser
   * @private
   */
  return function (e) {
    if (this._listeners) {
      var eventHandler = this._listeners[e.type + useCapture];
      if (e._dispatched == NULL) {
        e._dispatched = eventClock++;

        // When `e._dispatched` is smaller than the time when the targeted event
        // handler was attached we know we have bubbled up to an element that was added
        // during patching the DOM.
      } else if (e._dispatched < eventHandler._attached) {
        return;
      }
      return eventHandler(options.event ? options.event(e) : e);
    }
  };
}
var eventProxy = createEventProxy(false);
var eventProxyCapture = createEventProxy(true);

/**
 * @typedef {import('../internal').ComponentType} ComponentType
 * @typedef {import('../internal').ComponentChildren} ComponentChildren
 * @typedef {import('../internal').Component} Component
 * @typedef {import('../internal').PreactElement} PreactElement
 * @typedef {import('../internal').VNode} VNode
 */

/**
 * @template {any} T
 * @typedef {import('../internal').Ref<T>} Ref<T>
 */

/**
 * Diff two virtual nodes and apply proper changes to the DOM
 * @param {PreactElement} parentDom The parent of the DOM element
 * @param {VNode} newVNode The new virtual node
 * @param {VNode} oldVNode The old virtual node
 * @param {object} globalContext The current context object. Modified by
 * getChildContext
 * @param {string} namespace Current namespace of the DOM node (HTML, SVG, or MathML)
 * @param {Array<PreactElement>} excessDomChildren
 * @param {Array<Component>} commitQueue List of components which have callbacks
 * to invoke in commitRoot
 * @param {PreactElement} oldDom The current attached DOM element any new dom
 * elements should be placed around. Likely `null` on first render (except when
 * hydrating). Can be a sibling DOM element when diffing Fragments that have
 * siblings. In most cases, it starts out as `oldChildren[0]._dom`.
 * @param {boolean} isHydrating Whether or not we are in hydration
 * @param {any[]} refQueue an array of elements needed to invoke refs
 * @param {Document} doc The document object to use for creating elements
 */
function diff(parentDom, newVNode, oldVNode, globalContext, namespace, excessDomChildren, commitQueue, oldDom, isHydrating, refQueue, doc) {
  /** @type {any} */
  var tmp,
    newType = newVNode.type;

  // When passing through createElement it assigns the object
  // constructor as undefined. This to prevent JSON-injection.
  if (newVNode.constructor !== UNDEFINED) return NULL;

  // If the previous diff bailed out, resume creating/hydrating.
  if (oldVNode._flags & MODE_SUSPENDED && (
  // @ts-expect-error This is 1 or 0 (true or false)
  isHydrating = oldVNode._flags & MODE_HYDRATE) && oldVNode._component._excess) {
    excessDomChildren = oldVNode._component._excess;
    oldDom = excessDomChildren[0];
    oldVNode._component._excess = NULL;
  }
  if (tmp = options._diff) tmp(newVNode);
  outer: if (typeof newType == 'function') {
    try {
      var c,
        oldProps,
        oldState,
        snapshot,
        newProps = newVNode.props;
      var isClassComponent = newType.prototype && newType.prototype.render;

      // Necessary for createContext api. Setting this property will pass
      // the context value as `this.context` just for this component.
      tmp = newType.contextType;
      var provider = tmp && globalContext[tmp._id];
      var componentContext = tmp ? provider ? provider.props.value : tmp._defaultValue : globalContext;

      // Get component and set it to `c`
      if (oldVNode._component) {
        c = newVNode._component = oldVNode._component;
        if (c._bits & COMPONENT_PENDING_ERROR) {
          c._bits |= COMPONENT_PROCESSING_EXCEPTION;
        }
      } else {
        // Instantiate the new component
        if (isClassComponent) {
          // @ts-expect-error Trust me, Component implements the interface we want
          newVNode._component = c = new newType(newProps, componentContext); // eslint-disable-line new-cap
        } else {
          // @ts-expect-error Trust me, Component implements the interface we want
          newVNode._component = c = new BaseComponent(newProps, componentContext);
          c.constructor = newType;
          c.render = doRender;
        }
        if (provider) provider.sub(c);
        if (!c.state) c.state = {};
        c._globalContext = globalContext;
        c._bits |= COMPONENT_DIRTY;
        c._renderCallbacks = [];
        c._stateCallbacks = [];
      }

      // Invoke getDerivedStateFromProps
      if (isClassComponent && c._nextState == NULL) {
        c._nextState = c.state;
      }
      if (isClassComponent && newType.getDerivedStateFromProps != NULL) {
        if (c._nextState == c.state) {
          c._nextState = assign({}, c._nextState);
        }
        assign(c._nextState, newType.getDerivedStateFromProps(newProps, c._nextState));
      }
      oldProps = c.props;
      oldState = c.state;
      c._vnode = newVNode;

      // Invoke pre-render lifecycle methods
      if (!oldVNode._component) {
        if (isClassComponent && newType.getDerivedStateFromProps == NULL && c.componentWillMount != NULL) {
          c.componentWillMount();
        }
        if (isClassComponent && c.componentDidMount != NULL) {
          c._renderCallbacks.push(c.componentDidMount);
        }
      } else {
        if (isClassComponent && newType.getDerivedStateFromProps == NULL && newProps !== oldProps && c.componentWillReceiveProps != NULL) {
          c.componentWillReceiveProps(newProps, componentContext);
        }
        if (newVNode._original == oldVNode._original || !(c._bits & COMPONENT_FORCE) && c.shouldComponentUpdate != NULL && c.shouldComponentUpdate(newProps, c._nextState, componentContext) === false) {
          // More info about this here: https://gist.github.com/JoviDeCroock/bec5f2ce93544d2e6070ef8e0036e4e8
          if (newVNode._original != oldVNode._original) {
            // When we are dealing with a bail because of sCU we have to update
            // the props, state and dirty-state.
            // when we are dealing with strict-equality we don't as the child could still
            // be dirtied see #3883
            c.props = newProps;
            c.state = c._nextState;
            c._bits &= ~COMPONENT_DIRTY;
          }
          newVNode._dom = oldVNode._dom;
          newVNode._children = oldVNode._children;
          newVNode._children.some(function (vnode) {
            if (vnode) vnode._parent = newVNode;
          });
          EMPTY_ARR.push.apply(c._renderCallbacks, c._stateCallbacks);
          c._stateCallbacks = [];
          if (c._renderCallbacks.length) {
            commitQueue.push(c);
          }
          break outer;
        }
        if (c.componentWillUpdate != NULL) {
          c.componentWillUpdate(newProps, c._nextState, componentContext);
        }
        if (isClassComponent && c.componentDidUpdate != NULL) {
          c._renderCallbacks.push(function () {
            c.componentDidUpdate(oldProps, oldState, snapshot);
          });
        }
      }
      c.context = componentContext;
      c.props = newProps;
      c._parentDom = parentDom;
      c._bits &= ~COMPONENT_FORCE;
      var renderHook = options._render,
        count = 0;
      if (isClassComponent) {
        c.state = c._nextState;
        c._bits &= ~COMPONENT_DIRTY;
        if (renderHook) renderHook(newVNode);
        tmp = c.render(c.props, c.state, c.context);
        EMPTY_ARR.push.apply(c._renderCallbacks, c._stateCallbacks);
        c._stateCallbacks = [];
      } else {
        do {
          c._bits &= ~COMPONENT_DIRTY;
          if (renderHook) renderHook(newVNode);
          tmp = c.render(c.props, c.state, c.context);

          // Handle setState called in render, see #2553
          c.state = c._nextState;
        } while (c._bits & COMPONENT_DIRTY && ++count < 25);
      }

      // Handle setState called in render, see #2553
      c.state = c._nextState;
      if (c.getChildContext != NULL) {
        globalContext = assign({}, globalContext, c.getChildContext());
      }
      if (isClassComponent && oldVNode._component && c.getSnapshotBeforeUpdate != NULL) {
        snapshot = c.getSnapshotBeforeUpdate(oldProps, oldState);
      }
      var renderResult = tmp != NULL && tmp.type === Fragment && tmp.key == NULL ? cloneNode(tmp.props.children) : tmp;
      oldDom = diffChildren(parentDom, isArray(renderResult) ? renderResult : [renderResult], newVNode, oldVNode, globalContext, namespace, excessDomChildren, commitQueue, oldDom, isHydrating, refQueue, doc);

      // We successfully rendered this VNode, unset any stored hydration/bailout state:
      newVNode._flags &= RESET_MODE;
      if (c._renderCallbacks.length) {
        commitQueue.push(c);
      }
      if (c._bits & COMPONENT_PENDING_ERROR) {
        c._bits &= ~(COMPONENT_PROCESSING_EXCEPTION | COMPONENT_PENDING_ERROR);
      }
    } catch (e) {
      newVNode._original = NULL;
      // if hydrating or creating initial tree, bailout preserves DOM:
      if (isHydrating || excessDomChildren != NULL) {
        if (e.then) {
          var commentMarkersToFind = 0,
            done;
          newVNode._flags |= isHydrating ? MODE_HYDRATE | MODE_SUSPENDED : MODE_SUSPENDED;
          newVNode._component._excess = [];
          for (var i = 0; i < excessDomChildren.length; i++) {
            var child = excessDomChildren[i];
            if (child == NULL || done) continue;

            // When we encounter a boundary with $s we are opening
            // a boundary, this implies that we need to bump
            // the amount of markers we need to find before closing
            // the outer boundary.
            // We exclude the open and closing marker from
            // the future excessDomChildren but any nested one
            // needs to be included for future suspensions.
            if (child.nodeType == 8) {
              if (child.data == '$s') {
                if (commentMarkersToFind) {
                  newVNode._component._excess.push(child);
                }
                commentMarkersToFind++;
              } else if (child.data == '/$s') {
                commentMarkersToFind--;
                if (commentMarkersToFind) {
                  newVNode._component._excess.push(child);
                }
                done = commentMarkersToFind == 0;
                oldDom = excessDomChildren[i];
              }
              excessDomChildren[i] = NULL;
            } else if (commentMarkersToFind) {
              newVNode._component._excess.push(child);
              excessDomChildren[i] = NULL;
            }
          }
          if (!done) {
            while (oldDom && oldDom.nodeType == 8 && oldDom.nextSibling) {
              oldDom = oldDom.nextSibling;
            }
            excessDomChildren[excessDomChildren.indexOf(oldDom)] = NULL;
            newVNode._component._excess = [oldDom];
          }
          newVNode._dom = oldDom;
        } else {
          for (var _i = excessDomChildren.length; _i--;) {
            removeNode(excessDomChildren[_i]);
          }
          markAsForce(newVNode);
        }
      } else {
        newVNode._dom = oldVNode._dom;
        newVNode._children = oldVNode._children;
        if (!e.then) markAsForce(newVNode);
      }
      options._catchError(e, newVNode, oldVNode);
    }
  } else {
    oldDom = newVNode._dom = diffElementNodes(oldVNode._dom, newVNode, oldVNode, globalContext, namespace, excessDomChildren, commitQueue, isHydrating, refQueue, doc);
  }
  if (tmp = options.diffed) tmp(newVNode);
  return newVNode._flags & MODE_SUSPENDED ? UNDEFINED : oldDom;
}
function markAsForce(vnode) {
  if (vnode && vnode._component) vnode._component._bits |= COMPONENT_FORCE;
  if (vnode && vnode._children) vnode._children.forEach(markAsForce);
}

/**
 * @param {Array<Component>} commitQueue List of components
 * which have callbacks to invoke in commitRoot
 * @param {VNode} root
 */
function commitRoot(commitQueue, root, refQueue) {
  for (var i = 0; i < refQueue.length; i++) {
    applyRef(refQueue[i], refQueue[++i], refQueue[++i]);
  }
  if (options._commit) options._commit(root, commitQueue);
  commitQueue.some(function (c) {
    try {
      // @ts-expect-error Reuse the commitQueue variable here so the type changes
      commitQueue = c._renderCallbacks;
      c._renderCallbacks = [];
      commitQueue.some(function (cb) {
        // @ts-expect-error See above comment on commitQueue
        cb.call(c);
      });
    } catch (e) {
      options._catchError(e, c._vnode);
    }
  });
}
function cloneNode(node) {
  if (typeof node != 'object' || node == NULL || node._depth > 0) {
    return node;
  }
  if (isArray(node)) {
    return node.map(cloneNode);
  }
  return assign({}, node);
}

/**
 * Diff two virtual nodes representing DOM element
 * @param {PreactElement} dom The DOM element representing the virtual nodes
 * being diffed
 * @param {VNode} newVNode The new virtual node
 * @param {VNode} oldVNode The old virtual node
 * @param {object} globalContext The current context object
 * @param {string} namespace Current namespace of the DOM node (HTML, SVG, or MathML)
 * @param {Array<PreactElement>} excessDomChildren
 * @param {Array<Component>} commitQueue List of components which have callbacks
 * to invoke in commitRoot
 * @param {boolean} isHydrating Whether or not we are in hydration
 * @param {any[]} refQueue an array of elements needed to invoke refs
 * @param {Document} doc The document object to use for creating elements
 * @returns {PreactElement}
 */
function diffElementNodes(dom, newVNode, oldVNode, globalContext, namespace, excessDomChildren, commitQueue, isHydrating, refQueue, doc) {
  var oldProps = oldVNode.props || EMPTY_OBJ;
  var newProps = newVNode.props;
  var nodeType = /** @type {string} */newVNode.type;
  /** @type {any} */
  var i;
  /** @type {{ __html?: string }} */
  var newHtml;
  /** @type {{ __html?: string }} */
  var oldHtml;
  /** @type {ComponentChildren} */
  var newChildren;
  var value;
  var inputValue;
  var checked;

  // Tracks entering and exiting namespaces when descending through the tree.
  if (nodeType == 'svg') namespace = SVG_NAMESPACE;else if (nodeType == 'math') namespace = MATH_NAMESPACE;else if (!namespace) namespace = XHTML_NAMESPACE;
  if (excessDomChildren != NULL) {
    for (i = 0; i < excessDomChildren.length; i++) {
      value = excessDomChildren[i];

      // if newVNode matches an element in excessDomChildren or the `dom`
      // argument matches an element in excessDomChildren, remove it from
      // excessDomChildren so it isn't later removed in diffChildren
      if (value && 'setAttribute' in value == !!nodeType && (nodeType ? value.localName == nodeType : value.nodeType == 3)) {
        dom = value;
        excessDomChildren[i] = NULL;
        break;
      }
    }
  }
  if (dom == NULL) {
    if (nodeType == NULL) {
      return doc.createTextNode(newProps);
    }
    dom = doc.createElementNS(namespace, nodeType, newProps.is && newProps);

    // we are creating a new node, so we can assume this is a new subtree (in
    // case we are hydrating), this deopts the hydrate
    if (isHydrating) {
      if (options._hydrationMismatch) options._hydrationMismatch(newVNode, excessDomChildren);
      isHydrating = false;
    }
    // we created a new parent, so none of the previously attached children can be reused:
    excessDomChildren = NULL;
  }
  if (nodeType == NULL) {
    // During hydration, we still have to split merged text from SSR'd HTML.
    if (oldProps !== newProps && (!isHydrating || dom.data != newProps)) {
      dom.data = newProps;
    }
  } else {
    // If excessDomChildren was not null, repopulate it with the current element's children:
    excessDomChildren = excessDomChildren && slice.call(dom.childNodes);

    // If we are in a situation where we are not hydrating but are using
    // existing DOM (e.g. replaceNode) we should read the existing DOM
    // attributes to diff them
    if (!isHydrating && excessDomChildren != NULL) {
      oldProps = {};
      for (i = 0; i < dom.attributes.length; i++) {
        value = dom.attributes[i];
        oldProps[value.name] = value.value;
      }
    }
    for (i in oldProps) {
      value = oldProps[i];
      if (i == 'dangerouslySetInnerHTML') {
        oldHtml = value;
      } else if (i != 'children' && !(i in newProps) && !(i == 'value' && 'defaultValue' in newProps) && !(i == 'checked' && 'defaultChecked' in newProps)) {
        setProperty(dom, i, NULL, value, namespace);
      }
    }

    // During hydration, props are not diffed at all (including dangerouslySetInnerHTML)
    // @TODO we should warn in debug mode when props don't match here.
    var shouldRevalidateProps = oldVNode._flags & FORCE_PROPS_REVALIDATE;
    for (i in newProps) {
      value = newProps[i];
      if (i == 'children') {
        newChildren = value;
      } else if (i == 'dangerouslySetInnerHTML') {
        newHtml = value;
      } else if (i == 'value') {
        inputValue = value;
      } else if (i == 'checked') {
        checked = value;
      } else if ((!isHydrating || typeof value == 'function') && (oldProps[i] !== value || shouldRevalidateProps)) {
        setProperty(dom, i, value, oldProps[i], namespace);
      }
    }

    // If the new vnode didn't have dangerouslySetInnerHTML, diff its children
    if (newHtml) {
      // Avoid re-applying the same '__html' if it did not changed between re-render
      if (!isHydrating && (!oldHtml || newHtml.__html != oldHtml.__html && newHtml.__html != dom.innerHTML)) {
        dom.innerHTML = newHtml.__html;
      }
      newVNode._children = [];
    } else {
      if (oldHtml) dom.innerHTML = '';
      if (nodeType == 'foreignObject' || namespace == MATH_NAMESPACE && MATHML_TOKEN_ELEMENTS.test(nodeType)) {
        namespace = XHTML_NAMESPACE;
      }
      diffChildren(
      // @ts-expect-error
      nodeType == 'template' ? dom.content : dom, isArray(newChildren) ? newChildren : [newChildren], newVNode, oldVNode, globalContext, namespace, excessDomChildren, commitQueue, excessDomChildren ? excessDomChildren[0] : oldVNode._children && getDomSibling(oldVNode, 0), isHydrating, refQueue, doc);

      // Remove children that are not part of any vnode.
      if (excessDomChildren != NULL) {
        for (i = excessDomChildren.length; i--;) {
          removeNode(excessDomChildren[i]);
        }
      }
    }

    // As above, don't diff props during hydration
    if (!isHydrating) {
      i = 'value';
      if (nodeType == 'progress' && inputValue == NULL) {
        dom.removeAttribute('value');
      } else if (inputValue != UNDEFINED && (
      // #2756 For the <progress>-element the initial value is 0,
      // despite the attribute not being present. When the attribute
      // is missing the progress bar is treated as indeterminate.
      // To fix that we'll always update it when it is 0 for progress elements
      inputValue !== dom[i] || nodeType === 'progress' && !inputValue)) {
        setProperty(dom, i, inputValue, oldProps[i], namespace);
      }
      i = 'checked';
      if (checked != UNDEFINED && checked != dom[i]) {
        setProperty(dom, i, checked, oldProps[i], namespace);
      }
    }
  }
  return dom;
}

/**
 * Invoke or update a ref, depending on whether it is a function or object ref.
 * @param {Ref<any> & { _unmount?: unknown }} ref
 * @param {any} value
 * @param {VNode} vnode
 */
function applyRef(ref, value, vnode) {
  try {
    if (typeof ref == 'function') {
      if (typeof ref._unmount == 'function') {
        ref._unmount();
      }
      if (typeof ref._unmount != 'function' || value != NULL) {
        // Store the cleanup function on the function
        // instance object itself to avoid shape
        // transitioning vnode
        ref._unmount = ref(value);
      }
    } else ref.current = value;
  } catch (e) {
    options._catchError(e, vnode);
  }
}

/**
 * Unmount a virtual node from the tree and apply DOM changes
 * @param {VNode} vnode The virtual node to unmount
 * @param {VNode} parentVNode The parent of the VNode that initiated the unmount
 * @param {boolean} [skipRemove] Flag that indicates that a parent node of the
 * current element is already detached from the DOM.
 */
function unmount(vnode, parentVNode, skipRemove) {
  var r;
  if (options.unmount) options.unmount(vnode);
  if ((r = vnode.ref) && (!r.current || r.current == vnode._dom)) {
    applyRef(r, NULL, parentVNode);
  }
  if ((r = vnode._component) != NULL) {
    if (r.componentWillUnmount) {
      try {
        r.componentWillUnmount();
      } catch (e) {
        options._catchError(e, parentVNode);
      }
    }
    r._parentDom = NULL;
  }
  if (r = vnode._children) {
    for (var i = 0; i < r.length; i++) {
      if (r[i]) {
        unmount(r[i], parentVNode, skipRemove || typeof vnode.type != 'function');
      }
    }
  }
  if (!skipRemove) {
    removeNode(vnode._dom);
  }
  if (vnode._dom && vnode._dom._listeners) {
    vnode._dom._listeners = NULL;
  }
  vnode._dom = vnode._component = vnode._parent = NULL;
}

/** The `.render()` method for a PFC backing instance. */
function doRender(props, state, context) {
  return this.constructor(props, context);
}

/**
 * Render a Preact virtual node into a DOM element
 * @param {import('./internal').ComponentChild} vnode The virtual node to render
 * @param {import('./internal').PreactElement} parentDom The DOM element to render into
 */
function render(vnode, parentDom) {
  // https://github.com/preactjs/preact/issues/3794
  if (parentDom == document) {
    parentDom = document.documentElement;
  }
  if (options._root) options._root(vnode, parentDom);

  // @ts-expect-error
  var isHydrating = vnode && vnode._flags & MODE_HYDRATE;

  // To be able to support calling `render()` multiple times on the same
  // DOM node, we need to obtain a reference to the previous tree. We do
  // this by assigning a new `_children` property to DOM nodes which points
  // to the last rendered tree. By default this property is not present, which
  // means that we are mounting a new tree for the first time.
  var oldVNode = isHydrating ? NULL : parentDom._children;
  parentDom._children = createElement(Fragment, NULL, [vnode]);

  // List of effects that need to be called after diffing.
  var commitQueue = [],
    refQueue = [];
  diff(parentDom,
  // Determine the new vnode tree and store it on the DOM element on
  // our custom `_children` property.
  parentDom._children, oldVNode || EMPTY_OBJ, EMPTY_OBJ, parentDom.namespaceURI, oldVNode ? NULL : parentDom.firstChild ? slice.call(parentDom.childNodes) : NULL, commitQueue, oldVNode ? oldVNode._dom : parentDom.firstChild,
  // @ts-expect-error we are doing a bit-wise operation so it's either 0 or true
  isHydrating, refQueue, parentDom.ownerDocument);

  // Flush all queued effects
  commitRoot(commitQueue, parentDom._children, refQueue);
}

/**
 * Update an existing DOM element with data from a Preact virtual node
 * @param {import('./internal').ComponentChild} vnode The virtual node to render
 * @param {import('./internal').PreactElement} parentDom The DOM element to update
 */
function hydrate(vnode, parentDom) {
  // @ts-expect-error
  vnode._flags |= MODE_HYDRATE;
  render(vnode, parentDom);
}

/**
 * Clones the given VNode, optionally adding attributes/props and replacing its
 * children.
 * @param {import('./internal').VNode} vnode The virtual DOM element to clone
 * @param {object} props Attributes/props to add when cloning
 * @param {Array<import('./internal').ComponentChildren>} rest Any additional arguments will be used
 * as replacement children.
 * @returns {import('./internal').VNode}
 */
function cloneElement(vnode, props, children) {
  var normalizedProps = assign({}, vnode.props),
    key,
    ref,
    i;
  for (i in props) {
    if (i == 'key') key = props[i];else if (i == 'ref' && typeof vnode.type != 'function') ref = props[i];else normalizedProps[i] = props[i];
  }
  if (arguments.length > 2) {
    normalizedProps.children = arguments.length > 3 ? slice.call(arguments, 2) : children;
  }
  return createVNode(vnode.type, normalizedProps, key || vnode.key, ref || vnode.ref, NULL);
}

var i = 0;
function createContext(defaultValue) {
  function Context(props) {
    if (!this.getChildContext) {
      /** @type {Set<import('./internal').Component> | null} */
      var subs = new Set();
      var ctx = {};
      ctx[Context._id] = this;
      this.getChildContext = function () {
        return ctx;
      };
      this.componentWillUnmount = function () {
        subs = NULL;
      };
      this.shouldComponentUpdate = function (_props) {
        // @ts-expect-error even
        if (this.props.value != _props.value) {
          subs.forEach(function (c) {
            c._bits |= COMPONENT_FORCE;
            enqueueRender(c);
          });
        }
      };
      this.sub = function (c) {
        subs.add(c);
        var old = c.componentWillUnmount;
        c.componentWillUnmount = function () {
          if (subs) {
            subs.delete(c);
          }
          if (old) old.call(c);
        };
      };
    }
    return props.children;
  }
  Context._id = '__cC' + i++;
  Context._defaultValue = defaultValue;

  /** @type {import('./internal').FunctionComponent} */
  Context.Consumer = function (props, contextValue) {
    return props.children(contextValue);
  };

  // we could also get rid of _contextRef entirely
  Context.Provider = Context._contextRef = Context.Consumer.contextType = Context;
  return Context;
}

export { BaseComponent as Component, Fragment, cloneElement, createContext, createElement, createRef, createElement as h, hydrate, isValidElement, options, render, toChildArray };
//# sourceMappingURL=preact.mjs.map
