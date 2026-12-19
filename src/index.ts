
import {showOpenFilePicker, showSaveFilePicker} from 'file-system-access';

import {assertNever, OFF, Coord, GridRegion, Grid, EditorData, ULP, Cell} from './base.js';
import {loadULP as parseULP} from './fileformats.js';


function getElement(id: string): HTMLElement;
function getElement<T extends keyof HTMLElementTagNameMap = keyof HTMLElementTagNameMap>(id: string, type: T): HTMLElementTagNameMap[T];
function getElement(id: string, type?: string): HTMLElement {
    let out = document.getElementById(id);
    if (!out) {
        throw new Error(`Missing element: '${id}'`);
    }
    if (type !== undefined) {
        let tag = out.tagName.toLowerCase();
        if (tag !== type) {
            throw new Error(`Element '${id}' is required to be of type '${type}' but is of type '${tag}'`);
        }
    }
    return out;
}

let canvas = getElement('main', 'canvas');
let ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
ctx.imageSmoothingEnabled = false;

// current state
let ulp = new ULP(2);
let editorData = new EditorData();
ulp.editorData = editorData;
let grid = editorData.grid;

// current position
let currentGen = 0;
let scale: number = 32;
let topLeft: Coord = new Coord(0, 10, 5);
let pixelHeight: number = 1;
let pixelWidth: number = 1;
let displayOffset: Coord = new Coord(0, 0, 0);

// current mouse information
let cursorMode: 'pan' | 'edit' | 'select' = 'pan';
let mousePos: Coord = new Coord(0, 0, 0);
let isDragging: boolean = false;
let dragStartScreen: [number, number];
let dragStartGrid: Coord;
let dragStartTopLeft: Coord;
let drawState: string = 'u';
let sel: GridRegion | undefined = undefined;

// undo/redo setup
interface UndoState {
    ulp: ULP;
}
let undoBuffer: UndoState[] = [];
let redoBuffer: UndoState[] = [];
function getCurrentUndoState(): UndoState {
    return {
        ulp: ulp.copy(),
    };
}
function pushUndo(): void {
    undoBuffer.push(getCurrentUndoState());
}
function applyUndo(state: UndoState): void {
    loadNewULP(state.ulp);
}

// configuration
let config = new class {
    showGridlines: boolean = true;
};

/*

types:
    u - unknown
    s(n) - state n

modifiers (they go as prefixes):
    n - noclause
    e - error
    i(n)- inferred state n

*/

let cellStateData: {[key: string]: [name: string, color: string]} = {
    'u': ['unknown', '#00007f'],
    's0': ['off', '#000000'],
    's1': ['on', '#ffffff'],
};

type ParsedState = {noclause: boolean, error: boolean, inferred: number | undefined} & (
    | {type: 'unknown'}
    | {type: 'cell', state: number}
);

let stateCache = new Map<string, ParsedState>();
function parseState(state: string): ParsedState {
    let cached = stateCache.get(state);
    if (cached !== undefined) {
        return cached;
    }
    let fullState = state;
    let match: RegExpMatchArray | null;
    let noclause = false;
    let error = false;
    let inferred: number | undefined = undefined;
    while (state.length > 0) {
        if (state.startsWith('n')) {
            state = state.slice(1);
            noclause = true;
        } else if (state.startsWith('e')) {
            state = state.slice(1);
            error = true;
        } else if (match = state.match(/^i(\d+)/)) {
            state = state.slice(match[0].length);
            inferred = parseInt(match[1]);
        } else {
            break;
        }
    }
    let out: ParsedState;
    if (state === 'u') {
        out = {noclause, error, inferred, type: 'unknown'};
    } else if (match = state.match(/^s(\d+)$/)) {
        out = {noclause, error, inferred, type: 'cell', state: parseInt(match[1])};
    } else {
        throw new Error(`Invalid state: '${state}'`);
    }
    stateCache.set(fullState, out);
    return out;
}

// resize handler
function updateSizes(): void {
    let bb = canvas.getBoundingClientRect();
    canvas.height = Math.min(bb.bottom, window.innerHeight) - bb.top;
    canvas.width = Math.min(bb.right, window.innerWidth) - bb.left;
    pixelHeight = canvas.height / scale;
    pixelWidth = canvas.width / scale;
    updateScaleDisplay();
}
window.addEventListener('resize', updateSizes);
(new ResizeObserver(updateSizes)).observe(canvas);


// the custom element for folders

let openCloseElementTemplate = getElement('open-close-template', 'template').content;

class OpenCloseElement extends HTMLElement {

    static observedAttributes = ['open'];

    _iconOpenElt: HTMLElement;
    _iconClosedElt: HTMLElement;
    _contentsElt: HTMLElement;

    constructor(showLeftBar: boolean = true) {
        super();
        let root = this.attachShadow({mode: 'open'});
        root.appendChild(document.importNode(openCloseElementTemplate, true));
        this._iconOpenElt = root.getElementById('icon-open') as HTMLElement;
        this._iconClosedElt = root.getElementById('icon-closed') as HTMLElement;
        this._contentsElt = root.getElementById('contents') as HTMLElement;
        (root.getElementById('top') as HTMLElement).addEventListener('click', () => {
            this.open = !this.open;
        });
        if (this.getAttribute('open') !== null) {
            this._iconOpenElt.style.display = 'block';
            this._iconClosedElt.style.display = 'none';
            this._contentsElt.style.display = 'flex';
        }
        if (!showLeftBar) {
            (root.getElementById('left-bar') as HTMLElement).style.display = 'none';
        }
    }

    attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void {
        if (name === 'open') {
            if (newValue !== null) {
                this._iconOpenElt.style.display = 'block';
                this._iconClosedElt.style.display = 'none';
                this._contentsElt.style.display = 'flex';
            } else {
                this._iconOpenElt.style.display = 'none';
                this._iconClosedElt.style.display = 'block';
                this._contentsElt.style.display = 'none';
            }
        }
    }

    get open(): boolean {
        return this.getAttribute('open') !== null;
    }

    set open(value: boolean) {
        if (value) {
            this.setAttribute('open', 'open');
        } else {
            this.removeAttribute('open');
        }
    }

}

customElements.define('open-close', OpenCloseElement);


// rendering

function _drawGrid(grid: Grid<string>, offset: Coord): void {
    for (let screenY = -1; screenY < pixelHeight + 1; screenY++) {
        for (let screenX = -1; screenX < pixelWidth + 1; screenX++) {
            let x = screenX - offset.x;
            let y = screenY - offset.y;
            if (grid.isInBounds(x, y)) {
                ctx.fillStyle = cellStateData[grid.get(currentGen, x, y)][1];
                ctx.fillRect(screenX, screenY, 1, 1);
            }
        }
    }
}

function render(): void {
    // epsilon
    let e = 1/scale;
    // draw black background
    ctx.fillStyle = 'black';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // adjust canvas
    ctx.save();
    let offset = topLeft;
    let mod = new Coord(offset.t, offset.x % 1, offset.y % 1);
    ctx.scale(scale, scale);
    ctx.translate(mod.x, mod.y);
    offset = offset.sub(mod);
    // draw main grid cells
    _drawGrid(grid, offset);
    // draw gridlines
    if (config.showGridlines && scale > 8) {
        // horizontal
        for (let screenY = -1; screenY < pixelHeight + 1; screenY++) {
            let y = screenY - offset.y + displayOffset.y;
            ctx.fillStyle = y % 8 === 0 ? '#7f7f7f' : '#3f3f3f';
            ctx.fillRect(-1, screenY, pixelWidth + 2, e);
        }
        // vertical
        for (let screenX = -1; screenX < pixelWidth + 1; screenX++) {
            let x = screenX - offset.x + displayOffset.x;
            ctx.fillStyle = x % 8 === 0 ? '#7f7f7f' : '#3f3f3f';
            ctx.fillRect(screenX, -1, e, pixelHeight + 2);
        }
    }
    // draw selection
    if (sel) {
        let {x, y, width, height} = sel;
        ctx.fillStyle = '#00ff007f';
        ctx.fillRect(x + offset.x, y + offset.y, width, height);
    }
    // end
    ctx.restore();
}


// shift key detection

let shiftKeyPressed = false;

window.addEventListener('keydown', event => {
    if (event.key === 'Shift') {
        shiftKeyPressed = true;
    }
});

window.addEventListener('keyup', event => {
    if (event.key === 'Shift') {
        shiftKeyPressed = false;
    }
});


// backend

function getSelWithShiftKey(): GridRegion | undefined {
    if (sel === undefined) {
        return undefined;
    } else {
        if (shiftKeyPressed) {
            let out = new GridRegion(sel);
            out.t = 0;
            out.gens = grid.gens;
            return out;
        } else {
            return sel;
        }
    }
}

function setCell(pos: Coord, state: string): void {
    grid.set(pos, state);
    let data = parseState(state);
    let prev = ulp.grid.get(pos);
    switch (data.type) {
        case 'unknown':
            ulp.assign(prev, ulp.getNewVar());
            break;
        case 'cell':
            ulp.assign(prev, new Cell(data.state));
            break;
        default:
            assertNever(data);
    }
}

function ensureCanFit(x: number, y: number): [number, number] {
    if (x < 0 || y < 0) {
        let offset = new Coord(0, Math.max(0, -x), Math.max(0, -y));
        x = Math.max(x, 0);
        y = Math.max(y, 0);
        displayOffset = displayOffset.sub(offset);
        topLeft = topLeft.sub(offset);
        mousePos = mousePos.add(offset);
        dragStartGrid = dragStartGrid.add(offset);
        dragStartTopLeft = dragStartTopLeft.add(offset);
        if (sel !== undefined) {
            sel = sel.add(offset);
        }
        grid.expand({top: offset.y, left: offset.x}, 's0');
        ulp.grid.expand({top: offset.y, left: offset.x}, OFF);
        updateSizeDisplay();
    }
    if (x >= grid.width || y >= grid.height) {
        grid.expand({
            bottom: Math.max(0, y - grid.height + 1),
            right: Math.max(0, x - grid.width + 1),
        }, 's0');
        updateSizeDisplay();
    }
    return [x, y];
}

function ensureCanFitRegion(region: GridRegion): GridRegion {
    region = region.copy();
    let newXY = ensureCanFit(region.x, region.y);
    region.x = newXY[0];
    region.y = newXY[1];
    // no need to use the offset because it must be bigger than the previous
    ensureCanFit(region.x + region.width, region.y + region.height);
    return region;
}

function getRegion(region: GridRegion): string[][][] {
    region = ensureCanFitRegion(region);
    let out: string[][][] = [];
    for (let t = 0; t < region.gens; t++) {
        let layer: string[][] = [];
        for (let y = 0; y < region.height; y++) {
            layer.push(grid.data[t + region.t][y + region.y].slice(region.x, region.x + region.width));
        }
        out.push(layer);
    }
    return out;
}

function setRegion(region: GridRegion, value: string | string[][][]): void {
    region = ensureCanFitRegion(region);
    for (let pos of region) {
        let state: string;
        if (typeof value === 'string') {
            state = value;
        } else {
            let {t, x, y} = pos.sub(region.start);
            state = value[t][y][x];
        }
        setCell(pos, state);
    }
}


// mouse controls

let cursorPanButton = getElement('cursor-pan');
let cursorEditButton = getElement('cursor-edit');
let cursorSelectButton = getElement('cursor-select');

getElement('cursor-pan').addEventListener('click', () => {
    cursorMode = 'pan';
    cursorPanButton.classList.add('selected');
    cursorEditButton.classList.remove('selected');
    cursorSelectButton.classList.remove('selected');
    canvas.style.cursor = 'default';
});

getElement('cursor-edit').addEventListener('click', () => {
    cursorMode = 'edit';
    cursorPanButton.classList.remove('selected');
    cursorEditButton.classList.add('selected');
    cursorSelectButton.classList.remove('selected');
    canvas.style.cursor = 'default';
});

getElement('cursor-select').addEventListener('click', () => {
    cursorMode = 'select';
    cursorPanButton.classList.remove('selected');
    cursorEditButton.classList.remove('selected');
    cursorSelectButton.classList.add('selected');
    canvas.style.cursor = 'default';
});

let prevEditX: number | undefined = undefined;
let prevEditY: number | undefined = undefined;
let drawDeleteMode = false;

function editCell(isStart: boolean) {
    let {x, y} = mousePos;
    if (!isStart && x === prevEditX && y === prevEditY) {
        return;
    }
    [x, y] = ensureCanFit(x, y);
    if (isStart) {
        let oldState = grid.getAllowOOB(currentGen, x, y) ?? 's0';
        drawDeleteMode = oldState === drawState;
    }
    prevEditX = x;
    prevEditY = y;
    if (shiftKeyPressed) {
        for (let t = 0; t < grid.gens; t++) {
            setCell(new Coord(t, x, y), drawDeleteMode ? 's0' : drawState);
        }
    } else {
        setCell(new Coord(currentGen, x, y), drawDeleteMode ? 's0' : drawState);
    }
}

function rightClickAction(): void {
    let oldState = grid.getAllowOOB(mousePos) ?? 's0';
    let region = getSelWithShiftKey();
    if (region === undefined) {
        region = grid.getRegionAtTime(currentGen);
        if (shiftKeyPressed) {
            region.t = 0;
            region.gens = grid.gens;
        }
    }
    for (let pos of region) {
        if (grid.get(pos) === oldState) {
            setCell(pos, drawState);
        }
    }
}

let mouseIsInCanvas = false;

let selectMenuElt = getElement('select-menu');

canvas.addEventListener('mousedown', event => {
    if (event.buttons === 1) {
        // left click
        isDragging = true;
        dragStartScreen = [event.clientX, event.clientY];
        dragStartGrid = mousePos;
        dragStartTopLeft = topLeft;
        if (cursorMode === 'edit') {
            pushUndo();
            editCell(true);
        }
    } else if (event.buttons === 2) {
        // right click
        pushUndo();
        rightClickAction();
    } else if (event.buttons === 4) {
        // middle click
        drawState = grid.getAllowOOB(mousePos) ?? 's0';
    }
});

canvas.addEventListener('mouseup', event => {
    isDragging = false;
    if (cursorMode === 'select') {
        pushUndo();
        if (event.clientX === dragStartScreen[0] && event.clientY === dragStartScreen[1]) {
            sel = undefined;
            selectMenuElt.style.display = 'none';
        }
    }
});

canvas.addEventListener('mousemove', event => {
    mouseIsInCanvas = true;
    let rect = canvas.getBoundingClientRect();
    mousePos = new Coord(
        currentGen,
        Math.floor((event.clientX - rect.left - topLeft.x * scale) / scale),
        Math.floor((event.clientY - rect.top - topLeft.y * scale) / scale),
    );
    updatePosDisplay();
    if (isDragging) {
        if (cursorMode === 'pan') {
            topLeft = dragStartTopLeft.add(new Coord(
                0,
                (event.clientX - dragStartScreen[0]) / scale,
                (event.clientY - dragStartScreen[1]) / scale,
            ));
        } else if (cursorMode === 'edit') {
            pushUndo();
            editCell(false);
        } else if (cursorMode === 'select') {
            let {x: startX, y: startY} = dragStartGrid;
            let {x: endX, y: endY} = mousePos;
            if (startX > endX) {
                let temp = startX;
                startX = endX;
                endX = temp;
            }
            if (startY > endY) {
                let temp = startY;
                startY = endY;
                endY = temp;
            }
            sel = new GridRegion({
                x: startX,
                y: startY,
                t: currentGen,
                width: endX - startX + 1,
                height: endY - startY + 1,
                gens: 1,
            });
            selectMenuElt.style.display = 'flex';
        }
    }
});

canvas.addEventListener('mouseenter', event => {
    mouseIsInCanvas = true;
    let rect = canvas.getBoundingClientRect();
    mousePos = new Coord(
        currentGen,
        Math.floor((event.clientX - rect.left - topLeft.x * scale) / scale),
        Math.floor((event.clientY - rect.top - topLeft.y * scale) / scale)
    );
    updatePosDisplay();
});

canvas.addEventListener('mouseleave', () => {
    mouseIsInCanvas = false;
    isDragging = false;
    updatePosDisplay();
});

let wheelEvent: WheelEvent | undefined = undefined;
let totalDeltaY = 0;

canvas.addEventListener('wheel', event => {
    event.preventDefault();
    totalDeltaY += event.deltaY;
    wheelEvent = event;
});

const ZOOM_THRESHOLD = 10;
const ZOOM_STRENGTH = 0.3;
function applyWheel(): void {
    if (wheelEvent && Math.abs(totalDeltaY) > ZOOM_THRESHOLD) {
        let rect = canvas.getBoundingClientRect();
        let mouseX = wheelEvent.clientX - rect.left;
        let mouseY = wheelEvent.clientY - rect.top;
        let scaleAmount = totalDeltaY < 0 ? (1 + ZOOM_STRENGTH) : (1 - ZOOM_STRENGTH);
        let newScale = scale * scaleAmount;
        // newScale = Math.min(canvas.height / 8, newScale);
        topLeft = new Coord(
            currentGen,
            mouseX / newScale - (mouseX / scale - topLeft.x),
            mouseY / newScale - (mouseY / scale - topLeft.y),
        );
        scale = newScale;
        pixelHeight = canvas.height / scale;
        pixelWidth = canvas.width / scale;
        totalDeltaY = 0;
        wheelEvent = undefined;
        updateScaleDisplay();
    }
}


// selection manipulation

getElement('sel-cancel').addEventListener('click', () => {
    pushUndo();
    sel = undefined;
    selectMenuElt.style.display = 'none';
});

function moveSelection(by: Coord): void {
    let region = getSelWithShiftKey() as GridRegion;
    let data = getRegion(region);
    setRegion(region, 's0');
    setRegion(region.add(by), data);
    sel = (sel as GridRegion).add(by);
}

getElement('sel-move-up').addEventListener('click', () => {
    pushUndo();
    moveSelection(new Coord(0, 0, -1));
});

getElement('sel-move-down').addEventListener('click', () => {
    pushUndo();
    moveSelection(new Coord(0, 0, 1));
});

getElement('sel-move-left').addEventListener('click', () => {
    pushUndo();
    moveSelection(new Coord(0, -1, 0));
});

getElement('sel-move-right').addEventListener('click', () => {
    pushUndo();
    moveSelection(new Coord(0, 1, 0));
});

getElement('sel-clear').addEventListener('click', () => {
    pushUndo();
    setRegion(sel as GridRegion, 's0');
});


// generation slider

let genSliderElt = getElement('gen-slider', 'input');

genSliderElt.addEventListener('input', () => {
    currentGen = Number(genSliderElt.value);
});

function updateGenerationCount(): void {
    let gens = grid.gens;
    if (gens === 1) {
        genSliderElt.style.display = 'none';
        return;
    }
    genSliderElt.style.display = 'block';
    genSliderElt.min = '0';
    genSliderElt.max = String(gens - 1);
    genSliderElt.style.width = `${gens * 3}em`;
}


// info bars

let ruleElt = getElement('info-rule');

function setRule(rule: string): void {
    let func = ulp.addRuleClauseFunc(rule);
    ulp.clauseFuncs.pop();
    ulp.clauseFuncs[ulp.ruleFuncIndex] = func;
    ulp.removeAllRuleClauses();
    ulp.addAllRuleClauses();

}

ruleElt.addEventListener('click', () => {
    let rule = prompt('Enter new rule:');
    if (!rule) {
        return;
    }
    setRule(rule);
});

let infoScaleElt = getElement('info-scale');
function updateScaleDisplay(): void {
    let text: string;
    if (scale < 0.00001) {
        text = scale.toExponential();
    } else if (scale < 0.0001) {
        text = scale.toFixed(5);
    } else if (scale < 0.01) {
        text = scale.toFixed(4);
    } else if (scale < 0.1) {
        text = scale.toFixed(3);
    } else if (scale < 0.5) {
        text = scale.toFixed(2);
    } else if (scale < 10**10) {
        text = scale.toFixed(1);
    } else {
        text = scale.toExponential();
    }
    infoScaleElt.textContent = `scale = ${text}`;
}

let infoPosElt = getElement('info-pos');
function updatePosDisplay(): void {
    infoPosElt.textContent = `t = ${currentGen}`;
    if (mouseIsInCanvas) {
        let pos = mousePos.add(displayOffset);
        infoPosElt.textContent += `, x = ${pos.x}, y = ${pos.y}`;
    }
}

let infoSizeElt = getElement('info-size');
function updateSizeDisplay(): void {
    infoSizeElt.textContent = `width = ${grid.width}, height = ${grid.height}, gens = ${grid.gens}`;
}


// state picker

let statePickerElementTemplate = getElement('state-picker-template', 'template').content;
let statePickers: StatePickerElement[] = [];

export class StatePickerElement extends HTMLElement {

    static observedAttributes = ['name', 'color'];

    _nameElt: HTMLElement;
    _colorElt: HTMLElement;

    constructor() {
        super();
        let root = this.attachShadow({mode: 'open'});
        root.appendChild(document.importNode(statePickerElementTemplate, true));
        this._nameElt = root.getElementById('name') as HTMLElement;
        this._colorElt = root.getElementById('color') as HTMLElement;
        let value = this.getAttribute('value');
        if (value !== null) {
            let [name, color] = cellStateData[value];
            this._nameElt.textContent = name;
            this._colorElt.style.backgroundColor = color;
        }
        if (drawState === value) {
            this.classList.add('selected');
        }
        this.addEventListener('click', () => {
            if (drawState === this.value) {
                return;
            }
            for (let elt of statePickers) {
                elt.classList.remove('selected');
            }
            this.classList.add('selected');
            drawState = this.value;
        });
        statePickers.push(this);
    }

    attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void {
        if (name === 'value') {
            let [name, color] = cellStateData[newValue as string];
            this._nameElt.textContent = name;
            this._colorElt.style.backgroundColor = color;
        }
    }

    get value(): string {
        return this.getAttribute('value') as string;
    }

    set value(value: string) {
        this.setAttribute('value', value);
    }

}

customElements.define('state-picker', StatePickerElement);


// file menu

let fileHandle: FileSystemFileHandle | undefined = undefined;

let fileMenuElt = getElement('file-menu') as OpenCloseElement;

getElement('file-new').addEventListener('click', () => {
    if (grid.data.some(layer => layer.some(row => row.some(x => x !== 's0')))) {
        if (!confirm('Are you sure you want to delete the current search and make a new one?')) {
            fileMenuElt.open = false;
            return;
        }
    }
    loadNewULP(new ULP(2));
    fileMenuElt.open = false;
});

getElement('file-open').addEventListener('click', async () => {
    fileHandle = (await showOpenFilePicker())[0];
    let file = await fileHandle.getFile();
    let text = await file.text();
    loadNewULP(parseULP(text));
    fileMenuElt.open = false;
});

getElement('file-save').addEventListener('click', async () => {
    if (fileHandle === undefined) {
        fileHandle = await showSaveFilePicker();
    }
    let stream = await fileHandle.createWritable();
    await stream.write(ulp.toString());
    await stream.close();
    fileMenuElt.open = false;
});

getElement('file-export').addEventListener('click', () => {
    alert('Cannot export yet');
    fileMenuElt.open = false;
});


// tooltip fixing

document.querySelectorAll('[data-title]').forEach(elt => {
    elt.addEventListener('mouseenter', () => {
        let rect = elt.getBoundingClientRect();
        if (rect.bottom > window.innerHeight/2) {
            elt.classList.add('tooltip-top');
        } else {
            elt.classList.remove('tooltip-top');
        }
    });
});


// keybinds

let keybinds: {[key: string]: (event: KeyboardEvent) => void} = {

    // undo/redo
    'Ctrl-z'() {
        let value = undoBuffer.pop();
        if (value !== undefined) {
            redoBuffer.push(getCurrentUndoState());
            applyUndo(value);
        }
    },
    'Ctrl-Shift-z'() {
        let value = redoBuffer.pop();
        if (value) {
            pushUndo();
            applyUndo(value);
        }
    },
    'Ctrl-y'() {
        let value = redoBuffer.pop();
        if (value) {
            pushUndo();
            applyUndo(value);
        }
    },

};

window.addEventListener('keydown', event => {
    let key = event.key;
    if (event.metaKey) {
        key = 'Meta-' + key;
    }
    if (event.altKey) {
        key = 'Alt-' + key;
    }
    if (event.ctrlKey) {
        key = 'Ctrl-' + key;
    }
    if (key in keybinds) {
        keybinds[key](event);
    }
});


// main

function loadNewULP(ulp_: ULP): void {
    ulp = ulp_;
    if (ulp.editorData === undefined) {
        editorData = new EditorData();
        ulp.editorData = editorData;
    } else {
        editorData = ulp.editorData;
    }
    grid = editorData.grid;
    updateGenerationCount();
    setRule(ulp.getRule()[0]);
    updateScaleDisplay();
    updatePosDisplay();
    updateSizeDisplay();
}

function frame(): void {
    render();
    applyWheel();
    requestAnimationFrame(frame);
}

window.addEventListener('load', () => {
    updateSizes();
    requestAnimationFrame(frame);
});

ulp = new ULP(2);
ulp.addRuleClauseFunc('B3/S23');
loadNewULP(ulp);
grid.expand({end: 3, bottom: 4, right: 4}, 's0');
ulp.grid.expand({end: 3, bottom: 4, right: 4}, OFF);
updateGenerationCount();
grid.set(0, 1, 0, 's1');
grid.set(0, 2, 1, 's1');
grid.set(0, 0, 2, 's1');
grid.set(0, 1, 2, 's1');
grid.set(0, 2, 2, 's1');
