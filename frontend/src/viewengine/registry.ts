import type { Component } from 'vue';

/**
 * Element type registry. Each element type (vbox, tabs, plot, …) registers a
 * component; new types (e.g. a DICOM viewer) are added as plugins without
 * changing the view engine.
 */
const registry = new Map<string, Component>();

export function registerElement(type: string, component: Component) {
  registry.set(type, component);
}

export function elementComponent(type: string): Component | undefined {
  return registry.get(type);
}

export function registeredTypes(): string[] {
  return [...registry.keys()];
}
