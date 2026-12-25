import { useEffect, useLayoutEffect, useRef } from 'react';

/**
 * The browser's or phone's Back button closes what's open on top of the page, and only leaves the page when nothing is.
 *
 * Each open pop-up adds a step to the browser's history, at the same address, for Back to use up. The router never
 * hears about these steps. `layer` in a step's state says how many pop-ups were open there: 0 or missing is the page.
 * Closing a pop-up any other way takes its step out again, so Back never needs an extra press.
 * That happens just after the close, and would cancel a full page load (a login, a reload) started in the same instant.
 * Anything that needs both should start the load and leave the pop-up open.
 */
interface Layer {
    close: () => void;
}
type State = { idx?: number; key?: string; layer?: number } | null;

const layers: Layer[] = [];
/** The page as the router knows it, without a layer. */
let page: { state: State; url: string };
/** The layer the browser was on before the last press. */
let depth = 0;
/** Set while a move of our own is on its way. Moving through history isn't instant. */
let moving: number | undefined;
let waiting: number | undefined;
/** A move ended on the page before, so the step we're on may have no page of its own to go back to. */
let tooFar = false;
let pushStep: History['pushState'];
let replaceStep: History['replaceState'];

const here = () => window.history.state as State;
const layerHere = () => here()?.layer ?? 0;
const pageIs = (state: State) => {
    const { layer: _, ...rest } = state ?? {};
    page = { state: rest, url: window.location.href };
};

function move(steps: number) {
    window.clearTimeout(moving);
    // The browser can drop a move, for example when another page opens at the same moment.
    moving = window.setTimeout(() => {
        moving = undefined;
        settle();
    }, 1000);
    window.history.go(steps);
}

/** Gives every open pop-up its step, and takes out the steps of closed ones. */
function settle() {
    if (moving !== undefined) return;
    const extra = layerHere() - layers.length;
    if (extra > 0 && !tooFar) return move(-extra);
    // Refreshing just as a pop-up opens loses the page's own step. Going back again would end on the page before
    // forever, so this step becomes the page's.
    if (extra > 0) replaceStep({ ...page.state, layer: layers.length }, '', page.url);
    tooFar = false;
    for (let layer = layerHere() + 1; layer <= layers.length; layer++) pushStep({ ...page.state, layer }, '');
    depth = layerHere();
}

/** After the tap is dealt with, because one pop-up often takes the place of another. */
function settleSoon() {
    window.clearTimeout(waiting);
    waiting = window.setTimeout(settle);
}

/** The page's address can change while a pop-up is open. The page's own step gets the new one here. */
function updateStep() {
    if (window.location.href !== page.url || here()?.key !== page.state?.key) replaceStep({ ...page.state, layer: layerHere() }, '', page.url);
}

function onPop(e: PopStateEvent) {
    // An address someone typed, or a plain link. Counted like the router's own pages, so Back knows where it is.
    if (typeof here()?.idx !== 'number') {
        replaceStep({ ...here(), idx: (page.state?.idx ?? 0) + 1 }, '');
        window.clearTimeout(moving);
        moving = undefined;
        pageIs(here());
        depth = 0;
        return settleSoon();
    }
    const state = here();
    const layer = layerHere();
    /** How many pages too far back this is. */
    const short = (page.state?.idx ?? 0) - (state?.idx ?? 0);

    if (moving !== undefined) {
        e.stopImmediatePropagation();
        // A page opened while we were on the way: go to it.
        if (short > 0) {
            tooFar = true;
            return move(short);
        }
        window.clearTimeout(moving);
        moving = undefined;
        updateStep();
        depth = layer;
        return settleSoon();
    }

    // On to another page. The router takes it from here.
    if (layers.length === 0 || short < 0) {
        pageIs(state);
        depth = layer;
        // Forward can land on the step of a pop-up that's closed.
        return settleSoon();
    }

    e.stopImmediatePropagation();
    // Forward, to a pop-up that's closed.
    if (short === 0 && layer > depth) return move(depth - layer);
    // Some browsers skip a step nobody touched the page on, and land on the page before.
    if (short > 0) move(short);
    else updateStep();
    depth = layer;
    layers[layers.length - 1].close();
    // If it stayed open, or asked something first, it gets its step back.
    settleSoon();
}

/** Call once, before the router starts, so this hears about Back first. */
export function startBackButton() {
    const { history } = window;
    pushStep = history.pushState.bind(history);
    replaceStep = history.replaceState.bind(history);
    pageIs(here());
    // A new page opened from a pop-up takes the pop-up's step, so Back goes to the page, not the closed pop-up.
    history.pushState = (state, title, url) => {
        // On our way forward to the page: a new page drops everything ahead, so there's nothing left to go to.
        if ((here()?.idx ?? 0) < (page.state?.idx ?? 0)) {
            window.clearTimeout(moving);
            moving = undefined;
        }
        (layerHere() > 0 ? replaceStep : pushStep)(state, title, url);
        pageIs(state);
        settleSoon();
    };
    history.replaceState = (state, title, url) => {
        const layer = layerHere();
        replaceStep(layer > 0 ? { ...state, layer } : state, title, url);
        pageIs(state);
    };
    window.addEventListener('popstate', onPop);
}

/**
 * Takes out the step of a pop-up that was open before a refresh. Only once the router has read the address, because
 * the way there can pass the page before, and the router would open that one.
 */
export function useBackButtonTidy() {
    useEffect(settleSoon, []);
}

/**
 * Back calls `close` while `open`. The site's Dialog already does this. Use it for anything else that covers the page,
 * or for a step inside a pop-up that has its own way back. The one opened last closes first.
 */
export function useBackCloses(open: boolean, close?: () => void) {
    const now = useRef(close);
    now.current = close;
    const on = open && Boolean(close);
    useLayoutEffect(() => {
        if (!on) return;
        const layer: Layer = { close: () => now.current?.() };
        layers.push(layer);
        settleSoon();
        return () => {
            layers.splice(layers.indexOf(layer), 1);
            settleSoon();
        };
    }, [on]);
}
