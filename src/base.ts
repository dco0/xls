
import {unparseMAPRuleFull, MAPPattern, MAPB0Pattern, createPattern} from '../lifeweb/lib/index.js';


export class XLSError extends Error {

    name: string = 'XLSError';
    [Symbol.toStringTag]: string = 'XLSError';

}


export function assertNever(value: never): never {
    throw new Error(`Unreachable code reached`);
}


export function isStrictEqualRecursive(x: unknown, y: unknown): x is typeof y {
    if (!(x && typeof x === 'object' && y && typeof y === 'object')) {
        return x === y;
    } else if (Array.isArray(x)) {
        if (!(Array.isArray(y) && x.length === y.length)) {
            return false;
        }
        for (let i = 0; i < x.length; i++) {
            if (!isStrictEqualRecursive(x[i], y[i])) {
                return false;
            }
        }
        return true;
    } else {
        if (!(Object.getPrototypeOf(x) === Object.getPrototypeOf(y))) {
            return false;
        }
        let xKeys = Reflect.ownKeys(x).sort();
        let yKeys = Reflect.ownKeys(y).sort();
        if (JSON.stringify(xKeys) !== JSON.stringify(yKeys)) {
            return false;
        }
        for (let key of xKeys) {
            if (!isStrictEqualRecursive((x as any)[key], (y as any)[key])) {
                return false;
            }
        }
        return true;
    }
}


let cellMap = new Map<number, Cell>();

export class Cell {

    value: number;

    constructor(value: number) {
        this.value = value;
        let possibleOut = cellMap.get(value);
        if (possibleOut !== undefined) {
            return possibleOut;
        }
        cellMap.set(value, this);
    }

}

export const OFF = new Cell(0);
export const ON = new Cell(1);


export interface CoordLike {
    t: number;
    x: number;
    y: number;
}

export class Coord implements CoordLike {

    t: number;
    x: number;
    y: number;

    constructor(t: number, x: number, y: number) {
        this.t = t;
        this.x = x;
        this.y = y;
    }

    toString(): string {
        return `(${this.t}, ${this.x}, ${this.y})`;
    }

    copy(): Coord {
        return new Coord(this.t, this.x, this.y);
    }

    eq(other: Coord): boolean {
        return this.t === other.t && this.x === other.x && this.y === other.y;
    }

    add(other: Coord): Coord {
        return new Coord(this.t + other.t, this.x + other.x, this.y + other.y);
    }

    sub(other: Coord): Coord {
        return new Coord(this.t - other.t, this.x - other.x, this.y - other.y);
    }

    mod(other: Coord): Coord {
        return new Coord(this.t % other.t, this.x % other.x, this.y % other.y);
    }

}


export class LookupTableClauseFunc {

    readonly ulp: ULP;

    varCount: number;
    table: number[];

    constructor(ulp: ULP, varCount: number) {
        this.ulp = ulp;
        this.varCount = varCount;
        this.table = new Array(ulp.maxStates ** varCount);
        this.table.fill(0);
    }

    toString(): string {
        return `${this.varCount} lookup_table ${this.table.join(' ')}`;
    }
    
    copy(ulp?: ULP): LookupTableClauseFunc {
        let out = new LookupTableClauseFunc(ulp ?? this.ulp, this.varCount);
        out.table = structuredClone(this.table);
        return out;
    }

}


export type ClauseFunc = LookupTableClauseFunc;


export class Clause {
    
    readonly ulp: ULP;

    func: ClauseFunc;
    data: Cell[];

    constructor(ulp: ULP, func: ClauseFunc, data: Cell[]) {
        this.ulp = ulp;
        this.func = func;
        this.data = data;
    }

    toString(): string {
        return `${this.ulp.clauseFuncs.indexOf(this.func)} ${this.data.length} ${this.data.join(' ')}`;
    }

    copy(ulp?: ULP, func?: LookupTableClauseFunc): Clause {
        let out = new Clause(ulp ?? this.ulp, func ?? this.func, this.data.slice());
        return out;
    }

}


export type EditorCellValue =
    | {type: 'unknown'}
    | {type: 'state', state: number}
    | {type: 'unset'}
    | {type: 'period', period: number}
;

export class EditorCell {

    readonly ulp: ULP;
    key: string;
    value: EditorCellValue;
    clauseFunc: ClauseFunc | undefined;
    inferred: false | number | undefined;

    constructor(ulp: ULP, value: EditorCellValue, clauseFunc: ClauseFunc | undefined, inferred: false | number | undefined) {
        this.ulp = ulp;
        this.value = value;
        this.clauseFunc = clauseFunc;
        this.inferred = inferred;
        this.key = this._getKey();
        let possibleOut = this.ulp.editorCellMap.get(this.key);
        if (possibleOut !== undefined) {
            return possibleOut;
        }
        this.ulp.editorCellMap.set(this.key, this);
    }

    _getKey(): string {
        let value = this.value;
        let key = (() => {
            switch (value.type) {
                case 'unknown':
                    return 'u';
                case 'state':
                    return `s${value.state}`;
                case 'unset':
                    return `v`;
                case 'period':
                    return `p${value.period}`;
                default:
                    assertNever(value);
            }
        })();
        if (this.clauseFunc === undefined) {
            key += `-n`;
        } else {
            if (this.clauseFunc !== this.ulp.getRuleFunc()) {
                key += `-f${this.ulp.clauseFuncs.indexOf(this.clauseFunc)}`;
            }
        }
        if (this.inferred !== undefined) {
            if (this.inferred === false) {
                key += '-e';
            } else {
                key += `-i${this.inferred}`;
            }
        }
        return key;
    }

    static fromKey(ulp: ULP, key: string): EditorCell {
        let value: EditorCellValue = {type: 'unknown'};
        let clauseFunc: ClauseFunc | undefined = ulp.getRuleFunc();
        let inferred: false | number | undefined = undefined;
        let match: RegExpMatchArray | null;
        for (let part of key.split('-')) {
            if (part === 'u') {
                value = {type: 'unknown'};
            } else if (match = part.match(/^s(\d+)$/)) {
                value = {type: 'state', state: Number(match[1])};
            } else if (part === 'v') {
                value = {type: 'unset'};
            } else if (match = part.match(/^p(\d+)$/)) {
                value = {type: 'period', period: Number(match[1])};
            } else if (part === 'n') {
                clauseFunc = undefined;
            } else if (match = part.match(/^f(\d+)$/)) {
                clauseFunc = ulp.clauseFuncs[Number(match[1])];
            } else if (part === 'e') {
                inferred = false;
            } else if (match = part.match(/^i(\d+)$/)) {
                inferred = Number(match[1]);
            } else {
                throw new Error(`Invalid editor cell key: '${key}'`);
            }
        }
        return new EditorCell(ulp, value, clauseFunc, inferred);
    }

    getName(): string {
        let out = (() => {
            let value = this.value;
            switch (value.type) {
                case 'unknown':
                    return `unknown`;
                case 'state':
                    if (this.ulp.maxStates === 2) {
                        if (value.state === 0) {
                            return `off`;
                        } else {
                            return `on`;
                        }
                    } else {
                        return `state ${value.state}`;
                    }
                case 'unset':
                    return `unset`;
                case 'period':
                    return `period ${value.period}`;
                default:
                    assertNever(value);
            }
        })();
        if (this.clauseFunc === undefined) {
            out = `noclause ${out}`;
        }
        if (this.inferred !== undefined) {
            if (this.inferred === false) {
                out = `${out} (error)`;
            } else {
                out = `${out} (inferred state ${this.inferred})`;
            }
        }
        return out;
    }

}


export interface GridRegionLike {
    t: number;
    x: number;
    y: number;
    width: number;
    height: number;
    gens: number;
}

export class GridRegion implements GridRegionLike {

    t: number;
    x: number;
    y: number;
    width: number;
    height: number;
    gens: number;

    constructor(data: Partial<GridRegionLike>) {
        this.t = data.t ?? 0;
        this.x = data.x ?? 0;
        this.y = data.y ?? 0;
        this.gens = data.gens ?? 1;
        this.width = data.width ?? 0;
        this.height = data.height ?? 0;
    }

    get start(): Coord {
        return new Coord(this.t, this.x, this.y);
    }

    get end(): Coord {
        return new Coord(this.t + this.gens, this.x + this.width, this.y + this.height);
    }

    copy(): GridRegion {
        return new GridRegion(this);
    }

    add(pos: Coord): GridRegion {
        return new GridRegion({
            t: this.t + pos.t,
            x: this.x + pos.x,
            y: this.y + pos.y,
            gens: this.gens,
            width: this.width,
            height: this.height,
        });
    }

    sub(pos: Coord): GridRegion {
        return new GridRegion({
            t: this.t - pos.t,
            x: this.x - pos.x,
            y: this.y - pos.y,
            gens: this.gens,
            width: this.width,
            height: this.height,
        });
    }

    [Symbol.iterator](): IterableIterator<Coord> {
        let t = 0;
        let x = 0;
        let y = 0;
        return {
            [Symbol.iterator]() {
                return this;
            },
            // arrow function so it uses the `this` context of the full method
            next: () => {
                if (t >= this.gens) {
                    return {
                        done: true,
                        value: undefined,
                    };
                }
                let out: IteratorResult<Coord> = {
                    done: false,
                    value: new Coord(this.t + t, this.x + x, this.y + y),
                };
                x++;
                if (x >= this.width) {
                    x = 0;
                    y++;
                    if (y >= this.height) {
                        y = 0;
                        t++;
                    }
                }
                return out;
            }
        };
    }

}


export class Grid<T>  {

    width: number = 0;
    height: number = 0;
    gens: number = 1;

    data: T[][][] = [[]];
    
    eq(other: Grid<T>): boolean {
        if (!(this.width === other.width && this.height === other.height && this.gens === other.gens)) {
            return false;
        }
        let thisData = this.data;
        let otherData = other.data;
        for (let t = 0; t < this.gens; t++) {
            for (let y = 0; y < this.height; y++) {
                for (let x = 0; x < this.height; x++) {
                    if (!isStrictEqualRecursive(thisData[t][y][x], otherData[t][y][x])) {
                        return false;
                    }
                }
            }
        }
        return true;
    }

    copy(): Grid<T> {
        let out = new Grid<T>();
        out.width = this.width;
        out.height = this.height;
        out.gens = this.gens;
        out.data = this.data.map(layer => layer.map(row => row.slice()));
        return out;
    }

    isInBounds(t: number, x: number, y: number): boolean;
    isInBounds(x: number, y: number): boolean;
    isInBounds(pos: CoordLike): boolean;
    isInBounds(_t: number | CoordLike, _x?: number, _y?: number): boolean {
        let t: number;
        let x: number;
        let y: number;
        if (typeof _t === 'object') {
            t = _t.t;
            x = _t.x;
            y = _t.y;
        } else if (_y === undefined) {
            t = 0;
            x = _t;
            y = _x as number;
        } else {
            t = _t;
            x = _x as number;
            y = _y as number;
        }
        return t >= 0 && t < this.gens && x >= 0 && x < this.width && y >= 0 && y < this.height;
    }

    get(t: number, x: number, y: number): T;
    get(pos: CoordLike): T;
    get(_t: number | CoordLike, _x?: number, _y?: number): T {
        let t: number;
        let x: number;
        let y: number;
        if (typeof _t === 'object') {
            t = _t.t;
            x = _t.x;
            y = _t.y;
        } else {
            t = _t;
            x = _x as number;
            y = _y as number;
        }
        if (!this.isInBounds(t, x, y)) {
            throw new Error(`Out of bounds get: t = ${t}, x = ${x}, y = ${y}`);
        }
        return this.data[t][y][x];
    }

    getAllowOOB(t: number, x: number, y: number): T | undefined;
    getAllowOOB(pos: CoordLike): T | undefined;
    getAllowOOB(_t: number | CoordLike, _x?: number, _y?: number): T | undefined {
        let t: number;
        let x: number;
        let y: number;
        if (typeof _t === 'object') {
            t = _t.t;
            x = _t.x;
            y = _t.y;
        } else {
            t = _t;
            x = _x as number;
            y = _y as number;
        }
        if (!this.isInBounds(t, x, y)) {
            return undefined;
        } else {
            return this.data[t][y][x];
        }
    }

    set(t: number, x: number, y: number, value: T): void;
    set(pos: CoordLike, value: T): void;
    set(_t: number | CoordLike, _x: number | T, _y?: number, _value?: T): void {
        let value: T;
        let t: number;
        let x: number;
        let y: number;
        if (typeof _t === 'object') {
            t = _t.t;
            x = _t.x;
            y = _t.y;
            value = _x as T;
        } else {
            t = _t;
            x = _x as number;
            y = _y as number;
            value = _value as T;
        }
        if (!this.isInBounds(t, x, y)) {
            throw new Error(`Out of bounds set: t = ${t}, x = ${x}, y = ${y}`);
        }
        this.data[t][y][x] = value;
    }

    entries(): IterableIterator<[Coord, T]> {
        let t = 0;
        let x = 0;
        let y = 0;
        return {
            [Symbol.iterator]() {
                return this;
            },
            // arrow function so it uses the `this` context of the full method
            next: () => {
                if (t >= this.gens) {
                    return {
                        done: true,
                        value: undefined,
                    };
                }
                let pos = new Coord(t, x, y);
                let out: IteratorResult<[Coord, T]> = {
                    done: false,
                    value: [pos, this.get(pos)],
                };
                x++;
                if (x >= this.width) {
                    x = 0;
                    y++;
                    if (y >= this.height) {
                        y = 0;
                        t++;
                    }
                }
                return out;
            }
        };
    }

    coords(): IterableIterator<Coord> {
        let t = 0;
        let x = 0;
        let y = 0;
        return {
            [Symbol.iterator]() {
                return this;
            },
            // arrow function so it uses the `this` context of the full method
            next: () => {
                if (t >= this.gens) {
                    return {done: true, value: undefined};
                }
                let out: IteratorResult<Coord> = {
                    done: false,
                    value: new Coord(t, x, y),
                };
                x++;
                if (x >= this.width) {
                    x = 0;
                    y++;
                    if (y >= this.height) {
                        y = 0;
                        t++;
                    }
                }
                return out;
            }
        };
    }

    values(): IterableIterator<T> {
        let t = 0;
        let x = 0;
        let y = 0;
        return {
            [Symbol.iterator]() {
                return this;
            },
            // arrow function so it uses the `this` context of the full method
            next: () => {
                if (t >= this.gens) {
                    return {done: true, value: undefined};
                }
                let out: IteratorResult<T> = {
                    done: false,
                    value: this.get(t, x, y),
                };
                x++;
                if (x >= this.width) {
                    x = 0;
                    y++;
                    if (y >= this.height) {
                        y = 0;
                        t++;
                    }
                }
                return out;
            }
        };
    }

    expand({top = 0, bottom = 0, left = 0, right = 0, start = 0, end = 0}: {top?: number, bottom?: number, left?: number, right?: number, start?: number, end?: number}, value: T | (() => T)): void {
        let newWidth = this.width + left + right;
        let newHeight = this.height + top + bottom;
        let newGens = this.gens + start + end;
        // first make empty placeholders
        // then paste them in
        for (let layer of this.data) {
            for (let row of layer) {
                for (let x = 0; x < left; x++) {
                    row.unshift(typeof value === 'function' ? (value as (() => T))() : value);
                }
                for (let x = 0; x < right; x++) {
                    row.push(typeof value === 'function' ? (value as (() => T))() : value);
                }
            }
            for (let y = 0; y < top; y++) {
                let row: T[] = [];
                for (let x = 0; x < newWidth; x++) {
                    row.push(typeof value === 'function' ? (value as (() => T))() : value);
                }
                layer.unshift(row);
            }
            for (let i = 0; i < bottom; i++) {
                let row: T[] = [];
                for (let x = 0; x < newWidth; x++) {
                    row.push(typeof value === 'function' ? (value as (() => T))() : value);
                }
                layer.push(row);
            }
        }
        for (let t = 0; t < start; t++) {
            let layer: T[][] = [];
            for (let y = 0; y < newHeight; y++) {
                let row: T[] = [];
                for (let x = 0; x < newWidth; x++) {
                    row.push(typeof value === 'function' ? (value as (() => T))() : value);
                }
                layer.push(row);
            }
            this.data.unshift(layer);
        }
        for (let t = 0; t < end; t++) {
            let layer: T[][] = [];
            for (let y = 0; y < newHeight; y++) {
                let row: T[] = [];
                for (let x = 0; x < newWidth; x++) {
                    row.push(typeof value === 'function' ? (value as (() => T))() : value);
                }
                layer.push(row);
            }
            this.data.push(layer);
        }
        this.width = newWidth;
        this.height = newHeight;
        this.gens = newGens;
    }

    shrink({start = 0, end = 0, left = 0, right = 0, top = 0, bottom = 0}: {start?: number, end?: number, left?: number, right?: number, top?: number, bottom?: number}): void {
        let newWidth = this.width - left - right;
        let newHeight = this.height - top - bottom;
        let newGens = this.gens - start - end;
        for (let layer of this.data) {
            for (let row of layer) {
                for (let i = 0; i < left; i++) {
                    row.shift();
                }
                for (let i = 0; i < right; i++) {
                    row.pop();
                }
            }
            for (let i = 0; i < top; i++) {
                layer.shift();
            }
            for (let i = 0; i < bottom; i++) {
                layer.pop();
            }
        }
        for (let i = 0; i < start; i++) {
            this.data.shift();
        }
        for (let i = 0; i < end; i++) {
            this.data.pop();
        }
        this.width = newWidth;
        this.height = newHeight;
        this.gens = newGens;
    }

    flipHorizontal(): void {
        this.data = this.data.map(grid => grid.map(row => row.reverse()));
    }

    flipVertical(): void {
        this.data = this.data.map(grid => grid.reverse());
    }

    rotateLeft(): void {
        this.flipDiagonal();
        this.flipVertical();
    }

    rotateRight(): void {
        this.flipDiagonal()
        this.flipHorizontal();
    }

    rotate180(): void {
        this.flipHorizontal()
        this.flipVertical();
    }

    flipDiagonal(): void {
        this.data = this.data.map(grid => grid[0].map((_, i) => grid.map(row => row[i])));
    }

    flipAntiDiagonal(): void {
        this.flipDiagonal();
        this.rotate180();
    }

    getFullRegion(): GridRegion {
        return new GridRegion({
            t: 0,
            x: 0,
            y: 0,
            gens: this.gens,
            width: this.width,
            height: this.height,
        });
    }

    getRegionAtTime(t: number): GridRegion {
        return new GridRegion({
            t,
            x: 0,
            y: 0,
            gens: 1,
            width: this.width,
            height: this.height,
        })
    }

}


export class Options {

    backend: 'cnf' | 'vls' = 'vls';
    searchOrder: Coord[] = [];

    periodic: {dx: number, dy: number, period: number} | undefined = undefined;
    checkEarlyExhaustion: boolean = false;

    afterRuleText: string | undefined = undefined;
    showSolutions: boolean = true;
    maxSolutions: number | undefined = undefined;
    showMaxPartials: boolean = true;
    reportingInterval: number = 1;
    maxPartialReportingInterval: number = 1;

    toString(): string {
        let out: string[] = [];
        out.push(`backend = ${this.backend}`);
        out.push(`search_order_list: ${this.searchOrder.length}`);
        for (let pos of this.searchOrder) {
            out.push(`${pos.t} ${pos.x} ${pos.y}`);
        }
        out.push(``);
        if (this.periodic !== undefined) {
            let {dx, dy, period} = this.periodic;
            out.push(`periodic = (${dx}, ${dy})c/${period}`);
        }
        out.push(`check_early_exhaustion = ${Number(this.checkEarlyExhaustion)}`);
        out.push(``);
        if (this.afterRuleText !== undefined) {
            out.push(`after_rule_text = ${this.afterRuleText}`);
        }
        out.push(`show_solutions = ${Number(this.showSolutions)}`);
        if (this.maxSolutions !== undefined) {
            out.push(`max_solutions = ${this.maxSolutions}`);
        }
        out.push(`show_max_partials = ${Number(this.showSolutions)}`);
        out.push(`reporting_interval = ${this.reportingInterval}`);
        out.push(`max_partial_reporting_interval = ${this.maxPartialReportingInterval}`);
        out.push(``);
        return out.join('\n');
    }

    copy(): Options {
        let out = new Options();
        out.periodic = structuredClone(this.periodic);
        return out;
    }

}


export class EditorData {

    grid: Grid<EditorCell> = new Grid();

    toString(): string {
        let out: string[] = [];
        out.push(
            `grid: ${this.grid.width * this.grid.height * this.grid.gens}`,
            ``,
            ...this.grid.data.flatMap(layer => {
                return [
                    ...layer.map(row => row.join(' ')),
                    ``,
                ];
            }),
        );
        return out.join('\n');
    }

    copy(): EditorData {
        let out = new EditorData();
        out.grid = this.grid.copy();
        return out;
    }

}


export class ULP {

    readonly maxStates: number;

    varCount: number = 0;

    clauseFuncs: ClauseFunc[] = [];
    ruleFuncIndex: number = 0;
    clauses: Clause[] = [];

    grid: Grid<Cell>;

    options: Options;

    editorData: EditorData | undefined = undefined;
    editorCellMap: Map<string, EditorCell> = new Map();

    constructor(maxStates: number) {
        this.maxStates = maxStates;
        this.grid = new Grid();
        this.options = new Options();
    }

    toString(): string {
        let out = [
            ``,
            `[GRAPH]`,
            ``,
            `max_states = ${this.maxStates}`,
            ``,
            `var_count = ${this.varCount + this.maxStates}`,
            ``,
            `funcs: ${this.clauseFuncs.length}`,
            ...this.clauseFuncs.map(func => func.toString()),
            ``,
            `rule_func_index = ${this.ruleFuncIndex}`,
            ``,
            `clauses: ${this.clauses.length}`,
            ...this.clauses.map(clause => clause.toString()),
            ``,
            `[GRID]`,
            ``,
            `width = ${this.grid.width}`,
            `height = ${this.grid.height}`,
            `gens = ${this.grid.gens}`,
            ``,
            `grid: ${this.grid.width * this.grid.height * this.grid.gens}`,
            ``,
            ...this.grid.data.flatMap(layer => {
                return [
                    ...layer.map(row => row.join(' ')),
                    ``,
                ];
            }),
            ``,
            `[OPTIONS]`,
            ``,
            this.options.toString(),
        ];
        if (this.editorData !== undefined) {
            out.push(
                `[EDITOR_DATA]`,
                ``,
                this.editorData.toString(),
            );
        }
        return out.join('\n');
    }

    copy(): ULP {
        let out = new ULP(this.maxStates);
        let funcMap = new Map<ClauseFunc, ClauseFunc>();
        for (let func of this.clauseFuncs) {
            let copied = func.copy(out);
            out.clauseFuncs.push(copied);
            funcMap.set(func, copied);
        }
        for (let clause of this.clauses) {
            let newFunc = funcMap.get(clause.func);
            if (newFunc === undefined) {
                throw new Error(`Clause function cannot be mapped`);
            }
            let copied = clause.copy(out, newFunc);
            out.clauses.push(copied);
        }
        out.grid = this.grid.copy();
        out.options = this.options.copy();
        return out;
    }

    isVar(cell: Cell): boolean {
        return cell.value < this.maxStates;
    }

    getNewVar(): Cell {
        return new Cell(this.maxStates + (this.varCount++));
    }

    addLookupTableClauseFunc(varCount: number): LookupTableClauseFunc {
        let out = new LookupTableClauseFunc(this, varCount);
        this.clauseFuncs.push(out);
        return out;
    }

    addClause(func: ClauseFunc, data: Cell[]): Clause {
        let out = new Clause(this, func, data);
        this.clauses.push(out);
        return out;
    }

    reassign(from: Cell, to: Cell): void {
        if (from.value < this.maxStates) {
            if (to.value < this.maxStates) {
                if (from !== to) {
                    throw new XLSError(`Contradiction detected`);
                }
            } else {
                this.reassign(to, from);
            }
            return;
        }
        for (let clause of this.clauses) {
            for (let i = 0; i < clause.data.length; i++) {
                if (clause.data[i] === from) {
                    clause.data[i] = to;
                }
            }
        }
        for (let pos of this.grid.coords()) {
            if (from === this.grid.get(pos)) {
                this.grid.set(pos, to);
            }
        }
    }

    getRuleFunc(): ClauseFunc {
        return this.clauseFuncs[this.ruleFuncIndex];
    }

    addRuleClauseFunc(rule: string): LookupTableClauseFunc {
        let p = createPattern(rule);
        let vars: number;
        let trs: Uint8Array;
        if (p instanceof MAPPattern) {
            vars = 10;
            trs = p.trs;
        } else if (p instanceof MAPB0Pattern) {
            vars = 10;
            trs = p.evenTrs.map(x => x === 0 ? 1 : 0);
        } else {
            throw new Error(`Rules that are not 2-state range-1 Moore-neighborhood are not supported`);
        }
        let func = this.addLookupTableClauseFunc(vars);
        for (let i = 0; i < (1 << vars); i++) {
            func.table[i] = (trs[i >> 1] === (i & 1)) ? 0 : 1;
        }
        return func;
    }
    
    getRule(): [string, string] {
        let func = this.getRuleFunc();
        let trs = new Uint8Array(func.table.filter((_, i) => i % 2 === 0).map(x => x > 1 ? 2 : x));
        let min = unparseMAPRuleFull(trs.map(x => x === 2 ? 0 : x), 2);
        let max = unparseMAPRuleFull(trs.map(x => x === 2 ? 1 : x), 2);
        return [min, max];
    }

    setFromEditorData(): void {
        let data = this.editorData;
        if (data === undefined) {
            throw new Error(`ULP.setFromEditorData() called with no EditorData present in ULP`);
        }
        this.varCount = 0;
        this.clauses = [];
        // put the cells into the grid
        this.grid = new Grid();
        this.grid.expand({bottom: data.grid.height, right: data.grid.width, end: data.grid.gens}, OFF);
        let periodCellVars = new Map<string, Cell[]>();
        for (let [pos, cell] of data.grid.entries()) {
            this.grid.set(pos, (() => {
                let value = cell.value;
                switch (value.type) {
                    case 'unknown':
                        return this.getNewVar();
                    case 'state':
                        return new Cell(value.state);
                    case 'unset':
                        return this.getNewVar();
                    case 'period': {
                        let period = value.period;
                        let key = `${pos.x} ${pos.y} ${period}`;
                        let cached = periodCellVars.get(key);
                        if (cached !== undefined) {
                            return cached[pos.t % period];
                        }
                        let vars: Cell[] = [];
                        for (let i = 0; i < period; i++) {
                            vars.push(this.getNewVar());
                        }
                        periodCellVars.set(key, vars);
                        return vars[pos.t % period];
                    }
                    default:
                        assertNever(value);
                }
            })());
        }
        // add the rule clauses
        for (let [pos, cell] of data.grid.entries()) {
            if (cell.clauseFunc !== undefined) {
                this.addClause(cell.clauseFunc, [
                    this.grid.get(pos.add(new Coord(1, 0, 0))),
                    this.grid.getAllowOOB(pos.add(new Coord(0, 1, 1))) ?? OFF,
                    this.grid.getAllowOOB(pos.add(new Coord(0, 1, 0))) ?? OFF,
                    this.grid.getAllowOOB(pos.add(new Coord(0, 1, -1))) ?? OFF,
                    this.grid.getAllowOOB(pos.add(new Coord(0, 0, 1))) ?? OFF,
                    this.grid.get(pos),
                    this.grid.getAllowOOB(pos.add(new Coord(0, 0, -1))) ?? OFF,
                    this.grid.getAllowOOB(pos.add(new Coord(0, -1, 1))) ?? OFF,
                    this.grid.getAllowOOB(pos.add(new Coord(0, -1, 0))) ?? OFF,
                    this.grid.getAllowOOB(pos.add(new Coord(0, -1, -1))) ?? OFF,
                ]);
            }
        }
    }

    applyWrap(dx: number, dy: number): void {
        let ruleFunc = this.getRuleFunc();
        let offset = new Coord(0, dx, dy);
        for (let end of this.grid.getRegionAtTime(this.grid.gens - 1)) {
            let start = end.sub(offset);
            start.t = 0;
            if (!this.grid.isInBounds(start)) {
                // this cell doesn't exist at the start so it must be 0
                this.reassign(this.grid.get(end), OFF);
            } else {
                // bind the start and end together
                this.addClause(ruleFunc, [
                    this.grid.get(start),
                    this.grid.getAllowOOB(end.add(new Coord(0, 1, 1))) ?? OFF,
                    this.grid.getAllowOOB(end.add(new Coord(0, 1, 0))) ?? OFF,
                    this.grid.getAllowOOB(end.add(new Coord(0, 1, -1))) ?? OFF,
                    this.grid.getAllowOOB(end.add(new Coord(0, 0, 1))) ?? OFF,
                    this.grid.get(end),
                    this.grid.getAllowOOB(end.add(new Coord(0, 0, -1))) ?? OFF,
                    this.grid.getAllowOOB(end.add(new Coord(0, -1, 1))) ?? OFF,
                    this.grid.getAllowOOB(end.add(new Coord(0, -1, 0))) ?? OFF,
                    this.grid.getAllowOOB(end.add(new Coord(0, -1, -1))) ?? OFF,
                ]);
            }
        }
        for (let start of this.grid.getRegionAtTime(0)) {
            let end = start.add(offset);
            if (!this.grid.isInBounds(end)) {
                this.reassign(this.grid.get(start), OFF);
            }
        }
    }

}
