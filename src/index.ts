
import './globals.d.ts';

import {showOpenFilePicker, showSaveFilePicker} from 'file-system-access';
import {unparseMAPRuleFull} from './lifeweb/src/index.js';

import {Grid, EditorData, ULP, parseULP} from './base.js';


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

let ulp = new ULP(2);
let editorData = new EditorData();
ulp.editorData = editorData;
let grid = editorData.grid;

function loadULP(ulp_: ULP): void {
    ulp = ulp_;
    if (ulp.editorData === undefined) {
        editorData = new EditorData();
        ulp.editorData = editorData;
    } else {
        editorData = ulp.editorData;
    }
    grid = editorData.grid;
    updateGenerationCount();
    updateRuleDisplay();
}

// current editing and rendering state variables

let currentGen = 0;

let scale: number = 32;
let zoomThreshold: number = 10;
let zoomStrength: number = 0.2;
let topLeftX: number = 10;
let topLeftY: number = 5;
let pixelHeight: number = 1;
let pixelWidth: number = 1;

let cursorMode: 'pan' | 'edit' | 'select' = 'pan';
let mouseX: number = 0;
let mouseY: number = 0;
let isDragging: boolean = false;
let dragStart: [number, number];
let dragOffsetStart: [number, number];
let drawState: string = 'u';

// configuration

let config = new class {
    showGridlines: boolean = true;
};

/*
format:
    u - unknown
    s(n) - state n
*/

let cellStateData: {[key: string]: [name: string, color: string]} = {
    'u': ['unknown', '#00007f'],
    's0': ['off', '#000000'],
    's1': ['on', '#ffffff'],
};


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


// resize handler

function updateSizes(): void {
    let bb = canvas.getBoundingClientRect();
    canvas.height = Math.min(bb.bottom, window.innerHeight) - bb.top;
    canvas.width = Math.min(bb.right, window.innerWidth) - bb.left;
    pixelHeight = canvas.height / scale;
    pixelWidth = canvas.width / scale;
}

window.addEventListener('resize', updateSizes);

(new ResizeObserver(updateSizes)).observe(canvas);


// rendering

function drawGrid(grid: Grid<string>, t: number, drawX: number, drawY: number): void {
    ctx.save();
    let xOffset = topLeftX + drawX;
    let yOffset = topLeftY + drawY;
    let xMod = xOffset % 1;
    let yMod = yOffset % 1;
    ctx.scale(scale, scale);
    ctx.translate(xMod, yMod);
    let e = 1/scale;
    xOffset -= xMod;
    yOffset -= yMod;
    for (let screenY = -1; screenY < pixelHeight + 1; screenY++) {
        for (let screenX = -1; screenX < pixelWidth + 1; screenX++) {
            let x = screenX - xOffset;
            let y = screenY - yOffset;
            if (grid.isInBounds(x, y)) {
                ctx.fillStyle = cellStateData[grid.get(t, x, y)][1];
                ctx.fillRect(screenX - e, screenY - e, 1 + e*2, 1 + e*2);
            }
        }
    }
    if (config.showGridlines && scale > 8) {
        for (let screenY = -1; screenY < pixelHeight + 1; screenY++) {
            for (let screenX = -1; screenX < pixelWidth + 1; screenX++) {
                let x = screenX - xOffset + editorData.xOffset;
                let y = screenY - yOffset + editorData.yOffset;
                ctx.fillStyle = x % 8 === 0 ? '#7f7f7f' : '#3f3f3f';
                ctx.fillRect(screenX - e, screenY - e, 2*e, 1 + e*2);
                ctx.fillStyle = y % 8 === 0 ? '#7f7f7f' : '#3f3f3f';
                ctx.fillRect(screenX - e, screenY - e, 1 + e*2, e*2);
            }
        }
    }
    ctx.restore();
}

function render(): void {
    ctx.fillStyle = 'black';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawGrid(grid, currentGen, 0, 0);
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
    let x = mouseX;
    let y = mouseY;
    if (!isStart && x === prevEditX && y === prevEditY) {
        return;
    }
    prevEditX = x;
    prevEditY = y;
    if (x < 0 || y < 0) {
        let x2 = Math.max(0, -x);
        let y2 = Math.max(0, -y);
        topLeftX -= x2;
        topLeftY -= y2;
        mouseX -= x2;
        mouseY -= y2;
        editorData.xOffset -= x2;
        editorData.yOffset -= y2;
        grid.expand({
            top: y2,
            left: x2,
        }, 's0');
        x = Math.max(x, 0);
        y = Math.max(y, 0);
    }
    if (isStart) {
        let oldState = grid.getAllowOOB(currentGen, x, y) ?? 's0';
        drawDeleteMode = oldState === drawState;
    }
    if (x >= grid.width || y >= grid.height) {
        grid.expand({
            bottom: Math.max(0, y - grid.height + 1),
            right: Math.max(0, x - grid.width + 1),
        }, 's0');
    }
    grid.set(currentGen, x, y, drawDeleteMode ? 's0' : drawState);
}

let mouseIsInCanvas = false;

canvas.addEventListener('mousedown', event => {
    if (event.buttons === 1) {
        isDragging = true;
        dragStart = [event.clientX, event.clientY];
        dragOffsetStart = [topLeftX, topLeftY];
        if (cursorMode === 'edit') {
            editCell(true);
        }
    }
});

canvas.addEventListener('mouseup', () => {
    isDragging = false;
});

canvas.addEventListener('mousemove', event => {
    mouseIsInCanvas = true;
    let rect = canvas.getBoundingClientRect();
    mouseX = Math.floor((event.clientX - rect.left - topLeftX * scale) / scale);
    mouseY = Math.floor((event.clientY - rect.top - topLeftY * scale) / scale);
    if (isDragging) {
        if (cursorMode === 'pan') {
            topLeftX = dragOffsetStart[0] + (event.clientX - dragStart[0]) / scale;
            topLeftY = dragOffsetStart[1] + (event.clientY - dragStart[1]) / scale;
        } else if (cursorMode === 'edit') {
            editCell(false);
        }
    }
});

canvas.addEventListener('mouseenter', event => {
    mouseIsInCanvas = true;
    let rect = canvas.getBoundingClientRect();
    mouseX = Math.floor((event.clientX - rect.left - topLeftX * scale) / scale);
    mouseY = Math.floor((event.clientY - rect.top - topLeftY * scale) / scale);
});

canvas.addEventListener('mouseleave', () => {
    mouseIsInCanvas = false;
    isDragging = false;
});

let wheelEvent: WheelEvent | undefined = undefined;
let totalDeltaY = 0;

canvas.addEventListener('wheel', event => {
    event.preventDefault();
    totalDeltaY += event.deltaY;
    wheelEvent = event;
});

function applyWheel(): void {
    if (wheelEvent && Math.abs(totalDeltaY) > zoomThreshold) {
        let rect = canvas.getBoundingClientRect();
        let mouseX = wheelEvent.clientX - rect.left;
        let mouseY = wheelEvent.clientY - rect.top;
        let scaleAmount = totalDeltaY < 0 ? (1 + zoomStrength) : (1 - zoomStrength);
        let newScale = scale * scaleAmount;
        // newScale = Math.min(canvas.height / 8, newScale);
        let x = mouseX / scale - topLeftX;
        let y = mouseY / scale - topLeftY;
        topLeftX = mouseX / newScale - x;
        topLeftY = mouseY / newScale - y;
        scale = newScale;
        pixelHeight = canvas.height / scale;
        pixelWidth = canvas.width / scale;
        totalDeltaY = 0;
        wheelEvent = undefined;
    }
}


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


// rule changing

let ruleElt = getElement('info-rule');

function updateRuleDisplay(): void {
    let func = ulp.getRuleFunc();
    let trs = new Uint8Array(func.table.filter((_, i) => i % 2 === 0).map(x => x > 1 ? 2 : x));
    let min = unparseMAPRuleFull(trs.map(x => x === 2 ? 0 : x), 2);
    let max = unparseMAPRuleFull(trs.map(x => x === 2 ? 1 : x), 2);
    if (min === max) {
        ruleElt.textContent = min;
    } else {
        ruleElt.textContent = `${min} to ${max}`;
    }
}

ruleElt.addEventListener('click', () => {
    let rule = prompt('Enter new rule:');
    if (!rule) {
        return;
    }
    let func = ulp.addRuleClauseFunc(rule);
    ulp.clauseFuncs.pop();
    ulp.clauseFuncs[ulp.ruleFuncIndex] = func;
    updateRuleDisplay();
});


// status bar

let infoScaleElt = getElement('info-scale');
let infoPosElt = getElement('info-pos');
let infoSizeElt = getElement('info-size');

function updateStatusBars(): void {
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
    infoPosElt.textContent = `t = ${currentGen}`;
    if (mouseIsInCanvas) {
        infoPosElt.textContent += `, x = ${mouseX + editorData.xOffset}, y = ${mouseY + editorData.yOffset}`;
    }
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
    loadULP(new ULP(2));
    fileMenuElt.open = false;
});

getElement('file-open').addEventListener('click', async () => {
    fileHandle = (await showOpenFilePicker())[0];
    let file = await fileHandle.getFile();
    let text = await file.text();
    loadULP(parseULP(text));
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


// main

function frame(): void {
    render();
    applyWheel();
    updateStatusBars();
    requestAnimationFrame(frame);
}

window.addEventListener('load', () => {
    updateSizes();
    requestAnimationFrame(frame);
});

ulp = new ULP(2);
ulp.addRuleClauseFunc('B3/S23');
loadULP(ulp);
grid.expand({end: 3, bottom: 3, right: 3}, 's0');
updateGenerationCount();
grid.set(0, 1, 0, 's1');
grid.set(0, 2, 1, 's1');
grid.set(0, 0, 2, 's1');
grid.set(0, 1, 2, 's1');
grid.set(0, 2, 2, 's1');
