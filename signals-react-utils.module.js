import {Signal}from'@preact/signals-core';import {useSignal}from'@preact/signals-react';import {useSignals}from'@preact/signals-react/runtime';import {createElement,useMemo,Fragment}from'react';var Item = function Item(props) {
  useSignals();
  return typeof props.children === "function" ? props.children(props.v, props.i) : props.children;
};
Item.displayName = "Item";
function Show(props) {
  useSignals();
  var value = typeof props.when === "function" ? props.when() : props.when.value;
  if (!value) return props.fallback || null;
  return createElement(Item, {
    v: value,
    children: props.children
  });
}
Show.displayName = "Show";
function For(props) {
  useSignals();
  var cache = useMemo(function () {
    return new Map();
  }, []);
  var list = typeof props.each === "function" ? props.each() : props.each;
  var listValue = list instanceof Signal ? list.value : list;
  if (!listValue.length) return props.fallback || null;
  var removed = new Set(cache.keys());
  var items = listValue.map(function (value, index) {
    removed["delete"](value);
    if (!cache.has(value)) {
      var key = props.getKey ? props.getKey(value, index) : index;
      var result = createElement(Item, {
        v: value,
        key: key,
        i: index,
        children: props.children
      });
      cache.set(value, result);
      return result;
    }
    return cache.get(value);
  });
  removed.forEach(function (value) {
    cache["delete"](value);
  });
  return createElement(Fragment, {
    children: items
  });
}
For.displayName = "For";
function useLiveSignal(value) {
  var s = useSignal(value);
  if (s.peek() !== value) s.value = value;
  return s;
}
function useSignalRef(value) {
  var ref = useSignal(value);
  if (!("current" in ref)) Object.defineProperty(ref, "current", refSignalProto);
  return ref;
}
var refSignalProto = {
  configurable: true,
  get: function get() {
    return this.value;
  },
  set: function set(v) {
    this.value = v;
  }
};export{For,Show,useLiveSignal,useSignalRef};//# sourceMappingURL=signals-react-utils.module.js.map
