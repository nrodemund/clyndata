import { registerElement } from '../registry';
import BoxElement from './BoxElement.vue';
import TabsElement from './TabsElement.vue';
import LabelElement from './LabelElement.vue';
import TableElement from './TableElement.vue';
import PlotElement from './PlotElement.vue';
import TimeNavElement from './TimeNavElement.vue';
import SearchElement from './SearchElement.vue';
import DocumentsElement from './DocumentsElement.vue';
import MedicationElement from './MedicationElement.vue';
import { defineComponent, h, type PropType } from 'vue';
import type { ElementConfig } from '../types';

/** Built-in element types. Further types (e.g. dicom-viewer) register the same way. */
export function registerBuiltinElements() {
  const box = (direction: 'row' | 'column') =>
    defineComponent({
      props: { el: { type: Object as PropType<ElementConfig>, required: true } },
      setup: (p) => () => h(BoxElement, { el: p.el, direction }),
    });
  registerElement('vbox', box('column'));
  registerElement('hbox', box('row'));
  registerElement('panel', box('column'));
  registerElement('tabs', TabsElement);
  registerElement('label', LabelElement);
  registerElement('table', TableElement);
  registerElement('plot', PlotElement);
  registerElement('timenav', TimeNavElement);
  registerElement('search', SearchElement);
  registerElement('documents', DocumentsElement);
  registerElement('medication', MedicationElement);
}
