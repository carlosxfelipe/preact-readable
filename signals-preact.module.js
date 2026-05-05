import {Component,options,isValidElement,Fragment}from'preact';import {useMemo,useRef,useEffect}from'preact/hooks';import {effect,Signal,computed,signal,batch}from'@preact/signals-core';export{Signal,action,batch,computed,createModel,effect,signal,untracked}from'@preact/signals-core';var DEVTOOLS_ENABLED = typeof window !== "undefined" && !!window.__PREACT_SIGNALS_DEVTOOLS__;
var HAS_PENDING_UPDATE = 1 << 0;
var HAS_HOOK_STATE = 1 << 1;
var HAS_COMPUTEDS = 1 << 2;
var oldNotify,
  effectsQueue = [],
  domQueue = [];
// Capture the original `Effect.prototype._notify` method so that we can install
// custom `._notify`s for each different use-case but still call the original
// implementation in the end. Dispose the temporary effect immediately afterwards.
effect(function () {
  oldNotify = this._notify;
})();
// Install a Preact options hook
function hook(hookName, hookFn) {
  // @ts-ignore-next-line private options hooks usage
  options[hookName] = hookFn.bind(null, options[hookName] || function () {});
}
var currentComponent;
var finishUpdate;
function setCurrentUpdater(updater) {
  // end tracking for the current update:
  if (finishUpdate) {
    var finish = finishUpdate;
    finishUpdate = undefined;
    finish();
  }
  // start tracking the new update:
  finishUpdate = updater && updater._start();
}
function createUpdater(update, name) {
  var updater;
  effect(function () {
    updater = this;
  }, {
    name: name
  });
  updater._callback = update;
  return updater;
}
/** @todo This may be needed for complex prop value detection. */
// function isSignalValue(value: any): value is Signal {
// 	if (typeof value !== "object" || value == null) return false;
// 	if (value instanceof Signal) return true;
// 	// @TODO: uncomment this when we land Reactive (ideally behind a brand check)
// 	// for (let i in value) if (value[i] instanceof Signal) return true;
// 	return false;
// }
/**
 * A wrapper component that renders a Signal directly as a Text node.
 * @todo: in Preact 11, just decorate Signal with `type:null`
 */
function SignalValue(_ref) {
  var _this = this;
  var data = _ref.data;
  // hasComputeds.add(this);
  // Store the props.data signal in another signal so that
  // passing a new signal reference re-runs the text computed:
  var currentSignal = useSignal(data);
  currentSignal.value = data;
  var _useMemo = useMemo(function () {
      var self = _this;
      // mark the parent component as having computeds so it gets optimized
      var v = _this._vnode;
      while (v = v._parent) {
        if (v._component) {
          v._component._bits |= HAS_COMPUTEDS;
          break;
        }
      }
      var wrappedSignal = computed(function () {
        var s = currentSignal.value.value;
        return s === 0 ? 0 : s === true ? "" : s || "";
      });
      var isText = computed(function () {
        return !Array.isArray(wrappedSignal.value) && !isValidElement(wrappedSignal.value);
      });
      // Update text nodes directly without rerendering when the new value
      // is also text.
      var dispose = effect(function () {
        this._notify = notifyDomUpdates;
        // Subscribe to wrappedSignal updates only when its values are text...
        if (isText.value) {
          // ...but regardless of `self.base`'s current value, as it can be
          // undefined before mounting or a non-text node. In both of those cases
          // the update gets handled by a full rerender.
          var value = wrappedSignal.value;
          if (self._vnode && self._vnode._dom && self._vnode._dom.nodeType === 3) {
            self._vnode._dom.data = value;
          }
        }
      });
      // Piggyback this._updater's disposal to ensure that the text updater effect
      // above also gets disposed on unmount.
      var oldDispose = _this._updater._dispose;
      _this._updater._dispose = function () {
        dispose();
        oldDispose.call(this);
      };
      return [isText, wrappedSignal];
    }, []),
    isText = _useMemo[0],
    s = _useMemo[1];
  // Rerender the component whenever `data.value` changes from a VNode
  // to another VNode, from text to a VNode, or from a VNode to text.
  // That is, everything else except text-to-text updates.
  //
  // This also ensures that the backing DOM node types gets updated to
  // text nodes and back when needed.
  //
  // For text-to-text updates, `.peek()` is used to skip full rerenders,
  // leaving them to the optimized path above.
  return isText.value ? s.peek() : s.value;
}
SignalValue.displayName = "ReactiveTextNode";
Object.defineProperties(Signal.prototype, {
  constructor: {
    configurable: true,
    value: undefined
  },
  type: {
    configurable: true,
    value: SignalValue
  },
  props: {
    configurable: true,
    get: function get() {
      var s = this;
      return {
        data: {
          get value() {
            return s.value;
          }
        }
      };
    }
  },
  // Setting a VNode's _depth to 1 forces Preact to clone it before modifying:
  // https://github.com/preactjs/preact/blob/d7a433ee8463a7dc23a05111bb47de9ec729ad4d/src/diff/children.js#L77
  // @todo remove this for Preact 11
  _diff: {
    configurable: true,
    value: 1
  }
});
/** Inject low-level property/attribute bindings for Signals into Preact's diff */
hook("_diff" /* OptionsTypes.DIFF */, function (old, vnode) {
  if (typeof vnode.type === "string") {
    var signalProps;
    var props = vnode.props;
    for (var i in props) {
      if (i === "children") continue;
      var value = props[i];
      if (value instanceof Signal) {
        if (!signalProps) vnode.__np = signalProps = {};
        signalProps[i] = value;
        props[i] = value.peek();
      }
    }
  }
  old(vnode);
});
/** Set up Updater before rendering a component */
hook("_render" /* OptionsTypes.RENDER */, function (old, vnode) {
  old(vnode);
  // Ignore the Fragment inserted by preact.createElement().
  if (vnode.type !== Fragment) {
    setCurrentUpdater();
    var updater;
    var component = vnode._component;
    if (component) {
      component._bits &= ~HAS_PENDING_UPDATE;
      updater = component._updater;
      if (updater === undefined) {
        component._updater = updater = createUpdater(function () {
          var _updater$_debugCallba;
          if (DEVTOOLS_ENABLED) (_updater$_debugCallba = updater._debugCallback) == null || _updater$_debugCallba.call(updater);
          component._bits |= HAS_PENDING_UPDATE;
          component.setState({});
        }, typeof vnode.type === "function" ? vnode.type.displayName || vnode.type.name : "");
      }
    }
    currentComponent = component;
    setCurrentUpdater(updater);
  }
});
/** Finish current updater if a component errors */
hook("_catchError" /* OptionsTypes.CATCH_ERROR */, function (old, error, vnode, oldVNode) {
  setCurrentUpdater();
  currentComponent = undefined;
  old(error, vnode, oldVNode);
});
/** Finish current updater after rendering any VNode */
hook("diffed" /* OptionsTypes.DIFFED */, function (old, vnode) {
  setCurrentUpdater();
  currentComponent = undefined;
  var dom;
  // vnode._dom is undefined during string rendering,
  // so we use this to skip prop subscriptions during SSR.
  if (typeof vnode.type === "string" && (dom = vnode._dom)) {
    var props = vnode.__np;
    var renderedProps = vnode.props;
    if (props) {
      var updaters = dom._updaters;
      if (updaters) {
        for (var prop in updaters) {
          var updater = updaters[prop];
          if (updater !== undefined && !(prop in props)) {
            updater._dispose();
            // @todo we could just always invoke _dispose() here
            updaters[prop] = undefined;
          }
        }
      } else {
        updaters = {};
        dom._updaters = updaters;
      }
      for (var _prop in props) {
        var _updater = updaters[_prop];
        var _signal = props[_prop];
        if (_updater === undefined) {
          _updater = createPropUpdater(dom, _prop, _signal);
          updaters[_prop] = _updater;
        } else {
          _updater._update(_signal, renderedProps);
        }
      }
      for (var _prop2 in props) {
        renderedProps[_prop2] = props[_prop2];
      }
    }
  }
  old(vnode);
});
function createPropUpdater(dom, prop, propSignal, props) {
  var setAsProperty = prop in dom &&
  // SVG elements need to go through `setAttribute` because they
  // expect things like SVGAnimatedTransformList instead of strings.
  // @ts-ignore
  dom.ownerSVGElement === undefined;
  var changeSignal = signal(propSignal);
  // Track the last value we know was applied to the DOM, so we can skip
  // redundant updates without writing back to vnode.props (which would
  // clobber the Signal reference and break unmount/remount cycles).
  var lastRenderedValue = propSignal.peek();
  return {
    _update: function _update(newSignal, newProps) {
      changeSignal.value = newSignal;
      lastRenderedValue = newSignal.peek();
    },
    _dispose: effect(function () {
      this._notify = notifyDomUpdates;
      var value = changeSignal.value.value;
      // If Preact just rendered this value, don't render it again:
      if (lastRenderedValue === value) {
        lastRenderedValue = undefined;
        return;
      }
      lastRenderedValue = undefined;
      if (setAsProperty) {
        // @ts-ignore-next-line silly
        dom[prop] = value;
        // Match Preact's attribute handling: data-* and aria-* attributes
        // https://github.com/preactjs/preact/blob/main/src/diff/props.js#L132
      } else if (value != null && (value !== false || prop[4] === "-")) {
        dom.setAttribute(prop, value);
      } else {
        dom.removeAttribute(prop);
      }
    })
  };
}
/** Unsubscribe from Signals when unmounting components/vnodes */
hook("unmount" /* OptionsTypes.UNMOUNT */, function (old, vnode) {
  if (typeof vnode.type === "string") {
    var dom = vnode._dom;
    // vnode._dom is undefined during string rendering
    if (dom) {
      var updaters = dom._updaters;
      if (updaters) {
        dom._updaters = undefined;
        for (var prop in updaters) {
          var updater = updaters[prop];
          if (updater) updater._dispose();
        }
      }
    }
    vnode.__np = undefined;
  } else {
    var component = vnode._component;
    if (component) {
      var _updater2 = component._updater;
      if (_updater2) {
        component._updater = undefined;
        _updater2._dispose();
      }
    }
  }
  old(vnode);
});
/** Mark components that use hook state so we can skip sCU optimization. */
hook("_hook" /* OptionsTypes.HOOK */, function (old, component, index, type) {
  if (type < 3 || type === 9) component._bits |= HAS_HOOK_STATE;
  old(component, index, type);
});
/**
 * Auto-memoize components that use Signals/Computeds.
 * Note: Does _not_ optimize components that use hook/class state.
 */
Component.prototype.shouldComponentUpdate = function (props, state) {
  // Suspended vnodes should always update:
  if (this.__R) return true;
  // @todo: Once preactjs/preact#3671 lands, this could just use `currentUpdater`:
  var updater = this._updater;
  var hasSignals = updater && updater._sources !== undefined;
  // If this is a component using state, rerender
  // @ts-ignore
  for (var i in state) return true;
  if (this.__f || typeof this.u == "boolean" && this.u === true) {
    var hasHooksState = this._bits & HAS_HOOK_STATE;
    // if this component used no signals or computeds and no hooks state, update:
    if (!hasSignals && !hasHooksState && !(this._bits & HAS_COMPUTEDS)) return true;
    // if there is a pending re-render triggered from Signals,
    // or if there is hooks state, update:
    if (this._bits & HAS_PENDING_UPDATE) return true;
  } else {
    // if this component used no signals or computeds, update:
    if (!hasSignals && !(this._bits & HAS_COMPUTEDS)) return true;
    // if there is a pending re-render triggered from Signals,
    // or if there is hooks state, update:
    if (this._bits & (HAS_PENDING_UPDATE | HAS_HOOK_STATE)) return true;
  }
  // if any non-Signal props changed, update:
  for (var _i in props) {
    if (_i !== "__source" && props[_i] !== this.props[_i]) return true;
  }
  for (var _i2 in this.props) if (!(_i2 in props)) return true;
  // this is a purely Signal-driven component, don't update:
  return false;
};
function useSignal(value, options) {
  return useMemo(function () {
    return signal(value, options);
  }, []);
}
function useComputed(compute, options) {
  var $compute = useRef(compute);
  $compute.current = compute;
  currentComponent._bits |= HAS_COMPUTEDS;
  return useMemo(function () {
    return computed(function () {
      return $compute.current();
    }, options);
  }, []);
}
function safeRaf(callback) {
  var done = function done() {
    clearTimeout(timeout);
    cancelAnimationFrame(raf);
    callback();
  };
  var timeout = setTimeout(done, 35);
  var raf = requestAnimationFrame(done);
}
var deferEffects = typeof requestAnimationFrame === "undefined" ? setTimeout : safeRaf;
var deferDomUpdates = function deferDomUpdates(cb) {
  queueMicrotask(function () {
    queueMicrotask(cb);
  });
};
function flushEffects() {
  batch(function () {
    var inst;
    while (inst = effectsQueue.shift()) {
      oldNotify.call(inst);
    }
  });
}
function notifyEffects() {
  if (effectsQueue.push(this) === 1) {
    (options.requestAnimationFrame || deferEffects)(flushEffects);
  }
}
function flushDomUpdates() {
  batch(function () {
    var inst;
    while (inst = domQueue.shift()) {
      oldNotify.call(inst);
    }
  });
}
function notifyDomUpdates() {
  if (domQueue.push(this) === 1) {
    (options.requestAnimationFrame || deferDomUpdates)(flushDomUpdates);
  }
}
function useSignalEffect(cb, options) {
  var callback = useRef(cb);
  callback.current = cb;
  useEffect(function () {
    return effect(function () {
      this._notify = notifyEffects;
      return callback.current();
    }, options);
  }, []);
}
function useModel(factory) {
  var inst = useMemo(function () {
    return factory();
  }, []);
  useEffect(function () {
    return inst[Symbol.dispose];
  }, [inst]);
  return inst;
}
/**
 * @todo Determine which Reactive implementation we'll be using.
 * @internal
 */
// export function useReactive<T extends object>(value: T): Reactive<T> {
// 	return useMemo(() => reactive<T>(value), []);
// }
/**
 * @internal
 * Update a Reactive's using the properties of an object or other Reactive.
 * Also works for Signals.
 * @example
 *   // Update a Reactive with Object.assign()-like syntax:
 *   const r = reactive({ name: "Alice" });
 *   update(r, { name: "Bob" });
 *   update(r, { age: 42 }); // property 'age' does not exist in type '{ name?: string }'
 *   update(r, 2); // '2' has no properties in common with '{ name?: string }'
 *   console.log(r.name.value); // "Bob"
 *
 * @example
 *   // Update a Reactive with the properties of another Reactive:
 *   const A = reactive({ name: "Alice" });
 *   const B = reactive({ name: "Bob", age: 42 });
 *   update(A, B);
 *   console.log(`${A.name} is ${A.age}`); // "Bob is 42"
 *
 * @example
 *   // Update a signal with assign()-like syntax:
 *   const s = signal(42);
 *   update(s, "hi"); // Argument type 'string' not assignable to type 'number'
 *   update(s, {}); // Argument type '{}' not assignable to type 'number'
 *   update(s, 43);
 *   console.log(s.value); // 43
 *
 * @param obj The Reactive or Signal to be updated
 * @param update The value, Signal, object or Reactive to update `obj` to match
 * @param overwrite If `true`, any properties `obj` missing from `update` are set to `undefined`
 */
/*
export function update<T extends SignalOrReactive>(
    obj: T,
    update: Partial<Unwrap<T>>,
    overwrite = false
) {
    if (obj instanceof Signal) {
        obj.value = peekValue(update);
    } else {
        for (let i in update) {
            if (i in obj) {
                obj[i].value = peekValue(update[i]);
            } else {
                let sig = signal(peekValue(update[i]));
                sig[KEY] = i;
                obj[i] = sig;
            }
        }
        if (overwrite) {
            for (let i in obj) {
                if (!(i in update)) {
                    obj[i].value = undefined;
                }
            }
        }
    }
}
*/export{useComputed,useModel,useSignal,useSignalEffect};//# sourceMappingURL=signals-preact.module.js.map
