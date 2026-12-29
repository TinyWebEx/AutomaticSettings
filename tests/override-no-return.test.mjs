// Run with Node.js >= 22.15: node --test tests/override-no-return.test.mjs
// Stub only the sibling libraries and WebExtension/DOM boundary.
import { registerHooks } from "node:module";
import assert from "node:assert/strict";
import test from "node:test";

let errors = [];
globalThis.reportOverrideError = (...args) => errors.push(args);
const sources = {
    "../../lodash/debounce.js": "export default fn => fn;",
    "../../MessageHandler/CommonMessages.js": "export const showError = globalThis.reportOverrideError;"
};
const loader = registerHooks({
    resolve(specifier, context, nextResolve) {
        if (Object.hasOwn(sources, specifier)) {
            return { url: "data:text/javascript," + encodeURIComponent(sources[specifier]), shortCircuit: true };
        }
        return nextResolve(specifier, context);
    }
});
const settings = await import("../AutomaticSettings.js");
loader.deregister();

function fixture() {
    errors = [];
    const data = { example: "stored" };
    const listeners = {};
    const element = {
        value: "",
        dataset: {},
        getAttribute: name => ({ name: "example", type: "text" })[name] || null,
        hasAttribute: () => false,
        addEventListener: (event, fn) => { listeners[event] = fn; }
    };
    globalThis.browser = { storage: {
        managed: { get: async () => ({}) },
        sync: { get: async () => ({ ...data }), set: async values => Object.assign(data, values) }
    } };
    globalThis.document = {
        querySelectorAll: selector => [".setting", ".save-on-change"].includes(selector) ? [element] : [],
        getElementById: () => null
    };
    settings.Trigger.unregisterAll();
    settings.setDefaultOptionProvider(null);
    return { element, data, save: () => listeners.change({ target: element }) };
}

test("manual load and save overrides may return nothing", async () => {
    const { element, data, save } = fixture();
    settings.Trigger.addCustomLoadOverride("example", ({ elOption }) => {
        elOption.value = "custom";
    });
    settings.Trigger.addCustomSaveOverride("example", async () => {});
    await settings.init();
    assert.equal(element.value, "custom");
    element.value = "ignored by default save";
    await save();
    assert.equal(data.example, "stored");
    assert.deepEqual(errors, []);
});

test("void save override does not fall through to default saving", async () => {
    const { element, data, save } = fixture();
    settings.Trigger.addCustomSaveOverride("example", () => {});
    await settings.init();
    element.value = "not saved";
    await save();
    assert.equal(data.example, "stored");
    assert.deepEqual(errors, []);
});

test("explicit null also means no default handling", async () => {
    const { element, data, save } = fixture();
    settings.Trigger.addCustomLoadOverride("example", () => null);
    settings.Trigger.addCustomSaveOverride("example", () => null);
    await settings.init();
    assert.equal(element.value, "");
    element.value = "not saved";
    await save();
    assert.equal(data.example, "stored");
    assert.deepEqual(errors, []);
});

test("overrideContinue still forwards changes through subsequent callbacks and default handling", async () => {
    const { element, data, save } = fixture();
    settings.Trigger.addCustomLoadOverride("example", () => settings.Trigger.overrideContinue("loaded"));
    settings.Trigger.addCustomSaveOverride("example", () => settings.Trigger.overrideContinue("first"));
    settings.Trigger.addCustomSaveOverride("example", ({ optionValue }) => {
        assert.equal(optionValue, "first");
        return settings.Trigger.overrideContinue("second");
    });
    await settings.init();
    assert.equal(element.value, "loaded");
    await save();
    assert.equal(data.example, "second");
    assert.deepEqual(errors, []);
});

test("ordinary loading and saving still work", async () => {
    const { element, data, save } = fixture();
    await settings.init();
    assert.equal(element.value, "stored");
    element.value = "changed";
    await save();
    assert.equal(data.example, "changed");
    assert.deepEqual(errors, []);
});
