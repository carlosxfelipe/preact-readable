import {Signal,signal,computed,effect}from'@preact/signals-core';import {version,useRef,useMemo,useEffect,useState,useLayoutEffect}from'react';import {useSyncExternalStore}from'use-sync-external-store/shim/index.js';var _reactVersion$split$m = version.split(".").map(Number),
  major = _reactVersion$split$m[0];
var Empty = [];
// V19 https://github.com/facebook/react/blob/346c7d4c43a0717302d446da9e7423a8e28d8996/packages/shared/ReactSymbols.js#L15
// V18 https://github.com/facebook/react/blob/346c7d4c43a0717302d446da9e7423a8e28d8996/packages/shared/ReactSymbols.js#L15
var ReactElemType = Symbol["for"](major >= 19 ? "react.transitional.element" : "react.element");
var DEVTOOLS_ENABLED = typeof window !== "undefined" && !!window.__PREACT_SIGNALS_DEVTOOLS__;
function wrapJsx(jsx) {
  if (typeof jsx !== "function") return jsx;
  return function (type, props) {
    if (typeof type === "string" && props) {
      for (var i in props) {
        var v = props[i];
        if (i !== "children" && v instanceof Signal) {
          props[i] = v.value;
        }
      }
    }
    return jsx.call.apply(jsx, [jsx, type, props].concat([].slice.call(arguments, 2)));
  };
}
var symDispose = Symbol.dispose || Symbol["for"]("Symbol.dispose");
/**
 * Use this flag to represent a bare `useSignals` call that doesn't manually
 * close its effect store and relies on auto-closing when the next useSignals is
 * called or after a microtask
 */
var UNMANAGED = 0;
/**
 * Use this flag to represent a `useSignals` call that is manually closed by a
 * try/finally block in a component's render method. This is the default usage
 * that the react-transform plugin uses.
 */
var MANAGED_COMPONENT = 1;
/**
 * Use this flag to represent a `useSignals` call that is manually closed by a
 * try/finally block in a hook body. This is the default usage that the
 * react-transform plugin uses.
 */
var MANAGED_HOOK = 2;
var currentStore;
function startComponentEffect(prevStore, nextStore) {
  var endEffect = nextStore.effect._start();
  currentStore = nextStore;
  return finishComponentEffect.bind(nextStore, prevStore, endEffect);
}
function finishComponentEffect(prevStore, endEffect) {
  endEffect();
  currentStore = prevStore;
}
/**
 * A redux-like store whose store value is a positive 32bit integer (a
 * 'version').
 *
 * React subscribes to this store and gets a snapshot of the current 'version',
 * whenever the 'version' changes, we tell React it's time to update the
 * component (call 'onStoreChange').
 *
 * How we achieve this is by creating a binding with an 'effect', when the
 * `effect._callback' is called, we update our store version and tell React to
 * re-render the component ([1] We don't really care when/how React does it).
 *
 * [1]
 * @see https://react.dev/reference/react/useSyncExternalStore
 * @see
 * https://github.com/reactjs/rfcs/blob/main/text/0214-use-sync-external-store.md
 *
 * @param _usage An enum defining how this hook is used and whether it is
 * invoked in a component's body or hook body. See the comment on
 * `EffectStoreUsage` for more details.
 */
function createEffectStore(_usage, componentName) {
  var _ref;
  var effectInstance;
  var endEffect;
  var version = 0;
  var onChangeNotifyReact;
  var unsubscribe = effect(function () {
    effectInstance = this;
  }, {
    name: componentName || "Component"
  });
  effectInstance._callback = function () {
    version = version + 1 | 0;
    if (DEVTOOLS_ENABLED) {
      var _effectInstance$_debu;
      (_effectInstance$_debu = effectInstance._debugCallback) == null || _effectInstance$_debu.call(effectInstance);
    }
    if (onChangeNotifyReact) onChangeNotifyReact();
  };
  return _ref = {
    _usage: _usage,
    effect: effectInstance,
    subscribe: function subscribe(onStoreChange) {
      onChangeNotifyReact = onStoreChange;
      return function () {
        /**
         * Rotate to next version when unsubscribing to ensure that components are re-run
         * when subscribing again.
         *
         * In StrictMode, 'memo'-ed components seem to keep a stale snapshot version, so
         * don't re-run after subscribing again if the version is the same as last time.
         *
         * Because we unsubscribe from the effect, the version may not change. We simply
         * set a new initial version in case of stale snapshots here.
         */
        version = version + 1 | 0;
        onChangeNotifyReact = undefined;
        unsubscribe();
      };
    },
    getSnapshot: function getSnapshot() {
      return version;
    },
    _start: function _start() {
      // In general, we want to support two kinds of usages of useSignals:
      //
      // A) Managed: calling useSignals in a component or hook body wrapped in a
      //    try/finally (like what the react-transform plugin does)
      //
      // B) Unmanaged: Calling useSignals directly without wrapping in a
      //    try/finally
      //
      // For managed, we finish the effect in the finally block of the component
      // or hook body. For unmanaged, we finish the effect in the next
      // useSignals call or after a microtask.
      //
      // There are different tradeoffs which each approach. With managed, using
      // a try/finally ensures that only signals used in the component or hook
      // body are tracked. However, signals accessed in render props are missed
      // because the render prop is invoked in another component that may or may
      // not realize it is rendering signals accessed in the render prop it is
      // given.
      //
      // The other approach is "unmanaged": to call useSignals directly without
      // wrapping in a try/finally. This approach is easier to manually write in
      // situations where a build step isn't available but does open up the
      // possibility of catching signals accessed in other code before the
      // effect is closed (e.g. in a layout effect). Most situations where this
      // could happen are generally consider bad patterns or bugs. For example,
      // using a signal in a component and not having a call to `useSignals`
      // would be an bug. Or using a signal in `useLayoutEffect` is generally
      // not recommended since that layout effect won't update when the signals'
      // value change.
      //
      // To support both approaches, we need to track how each invocation of
      // useSignals is used, so we can properly transition between different
      // kinds of usages.
      //
      // The following table shows the different scenarios and how we should
      // handle them.
      //
      // Key:
      // 0 = UNMANAGED
      // 1 = MANAGED_COMPONENT
      // 2 = MANAGED_HOOK
      //
      // Pattern:
      // prev store usage -> this store usage: action to take
      //
      // - 0 -> 0: finish previous effect (unknown to unknown)
      //
      //   We don't know how the previous effect was used, so we need to finish
      //   it before starting the next effect.
      //
      // - 0 -> 1: finish previous effect
      //
      //   Assume previous invocation was another component or hook from another
      //   component. Nested component renders (renderToStaticMarkup within a
      //   component's render) won't be supported with bare useSignals calls.
      //
      // - 0 -> 2: capture & restore
      //
      //   Previous invocation could be a component or a hook. Either way,
      //   restore it after our invocation so that it can continue to capture
      //   any signals after we exit.
      //
      // - 1 -> 0: Do nothing. Signals already captured by current effect store
      // - 1 -> 1: capture & restore (e.g. component calls renderToStaticMarkup)
      // - 1 -> 2: capture & restore (e.g. hook)
      //
      // - 2 -> 0: Do nothing. Signals already captured by current effect store
      // - 2 -> 1: capture & restore (e.g. hook calls renderToStaticMarkup)
      // - 2 -> 2: capture & restore (e.g. nested hook calls)
      if (currentStore == undefined) {
        endEffect = startComponentEffect(undefined, this);
        return;
      }
      var prevUsage = currentStore._usage;
      var thisUsage = this._usage;
      if (prevUsage == UNMANAGED && thisUsage == UNMANAGED ||
      // 0 -> 0
      prevUsage == UNMANAGED && thisUsage == MANAGED_COMPONENT // 0 -> 1
      ) {
        // finish previous effect
        currentStore.f();
        endEffect = startComponentEffect(undefined, this);
      } else if (prevUsage == MANAGED_COMPONENT && thisUsage == UNMANAGED ||
      // 1 -> 0
      prevUsage == MANAGED_HOOK && thisUsage == UNMANAGED // 2 -> 0
      ) ; else {
        // nested scenarios, so capture and restore the previous effect store
        endEffect = startComponentEffect(currentStore, this);
      }
    },
    f: function f() {
      var end = endEffect;
      endEffect = undefined;
      end == null || end();
    }
  }, _ref[symDispose] = function () {
    this.f();
  }, _ref;
}
var noop = function noop() {};
function createEmptyEffectStore() {
  var _ref2;
  return _ref2 = {
    _usage: UNMANAGED,
    effect: {
      _sources: undefined,
      _callback: function _callback() {},
      _start: function _start() {
        return /* endEffect */noop;
      },
      _dispose: function _dispose() {}
    },
    subscribe: function subscribe() {
      return /* unsubscribe */noop;
    },
    getSnapshot: function getSnapshot() {
      return 0;
    },
    _start: function _start() {},
    f: function f() {}
  }, _ref2[symDispose] = function () {}, _ref2;
}
var emptyEffectStore = createEmptyEffectStore();
var _queueMicroTask = Promise.prototype.then.bind(Promise.resolve());
var finalCleanup;
function ensureFinalCleanup() {
  if (!finalCleanup) {
    finalCleanup = _queueMicroTask(cleanupTrailingStore);
  }
}
function cleanupTrailingStore() {
  var _currentStore;
  finalCleanup = undefined;
  (_currentStore = currentStore) == null || _currentStore.f();
}
var useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;
/**
 * Custom hook to create the effect to track signals used during render and
 * subscribe to changes to rerender the component when the signals change.
 */
function _useSignalsImplementation(_usage, componentName) {
  if (_usage === void 0) {
    _usage = UNMANAGED;
  }
  ensureFinalCleanup();
  var storeRef = useRef();
  if (storeRef.current == null) {
    if (typeof window === "undefined") {
      storeRef.current = emptyEffectStore;
    } else {
      storeRef.current = createEffectStore(_usage, componentName);
    }
  }
  var store = storeRef.current;
  useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  store._start();
  // note: _usage is a constant here, so conditional is okay
  if (_usage === UNMANAGED) useIsomorphicLayoutEffect(cleanupTrailingStore);
  return store;
}
/**
 * A wrapper component that renders a Signal's value directly as a Text node or JSX.
 */
function SignalValue(_ref3) {
  var data = _ref3.data;
  var store = _useSignalsImplementation(1);
  try {
    return data.value;
  } finally {
    store.f();
  }
}
// Decorate Signals so React renders them as <SignalValue> components.
Object.defineProperties(Signal.prototype, {
  $$typeof: {
    configurable: true,
    value: ReactElemType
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
  ref: {
    configurable: true,
    value: null
  }
});
function useSignals(usage, componentName) {
  return _useSignalsImplementation(usage, componentName);
}
function useSignal(value, options) {
  return useMemo(function () {
    return signal(value, options);
  }, Empty);
}
function useComputed(compute, options) {
  var $compute = useRef(compute);
  $compute.current = compute;
  return useMemo(function () {
    return computed(function () {
      return $compute.current();
    }, options);
  }, Empty);
}
function useSignalEffect(cb, options) {
  var callback = useRef(cb);
  callback.current = cb;
  useEffect(function () {
    return effect(function () {
      return callback.current();
    }, options);
  }, Empty);
}
function useModel(factory) {
  var _useState = useState(function () {
      return factory();
    }),
    inst = _useState[0];
  useEffect(function () {
    return inst[Symbol.dispose];
  }, [inst]);
  return inst;
}export{_useSignalsImplementation,ensureFinalCleanup,useComputed,useModel,useSignal,useSignalEffect,useSignals,wrapJsx};//# sourceMappingURL=signals-react-runtime.module.js.map
