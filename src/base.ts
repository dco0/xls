
import {MAPPattern, MAPB0Pattern, createPattern} from '../lifeweb/lib/index.js';


export class XLSError extends Error {

    name: string = 'XLSError';
    [Symbol.toStringTag]: string = 'XLSError';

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


export type Cell = number;

export const OFF = 0;
export const ON = 1;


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
    cellPos: Coord | undefined;

    constructor(ulp: ULP, func: ClauseFunc, data: number[], cellPos?: Coord) {
        this.ulp = ulp;
        this.func = func;
        this.data = data;
        this.cellPos = cellPos;
    }

    toString(): string {
        return `${this.ulp.clauseFuncs.indexOf(this.func)} ${this.data.length} ${this.data.join(' ')}`;
    }

    copy(ulp?: ULP, func?: LookupTableClauseFunc): Clause {
        let out = new Clause(ulp ?? this.ulp, func ?? this.func, structuredClone(this.data));
        return out;
    }

}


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

}


export interface GridLike<T = Cell> {

    width: number;
    height: number;
    gens: number;

    data: T[][][];

    eq(other: GridLike<T>): boolean;

    copy(): GridLike<T>;

    isInBounds(t: number, x: number, y: number): boolean;
    isInBounds(x: number, y: number): boolean;
    isInBounds(coord: CoordLike): boolean;

    get(t: number, x: number, y: number): T;
    get(coord: CoordLike): T;

    getAllowOOB(t: number, x: number, y: number): T | undefined;
    getAllowOOB(coord: CoordLike): T | undefined;

    set(t: number, x: number, y: number, value: T): void;
    set(pos: CoordLike, value: T): void;

    entries(): IterableIterator<[Coord, T]>;
    coords(): IterableIterator<Coord>;
    values(): IterableIterator<T>;

    flipHorizontal(): void;
    flipVertical(): void;
    rotateLeft(): void;
    rotateRight(): void;
    rotate180(): void;
    flipDiagonal(): void;
    flipAntiDiagonal(): void;

}


export class Grid<T> implements GridLike<T> {

    width: number = 0;
    height: number = 0;
    gens: number = 1;

    data: T[][][] = [[]];
    
    eq(other: GridLike<T>): boolean {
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
    isInBounds(coord: CoordLike): boolean;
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
    get(coord: CoordLike): T;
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
    getAllowOOB(coord: CoordLike): T | undefined;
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
            // arrow function so it uses the `this` context of the Grid
            next: () => {
                if (t >= this.gens) {
                    return {done: true, value: undefined};
                }
                let pos = new Coord(t, x, y);
                let out: IteratorResult<[Coord, T]> = {done: false, value: [pos, this.get(pos)]};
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
            // arrow function so it uses the `this` context of the Grid
            next: () => {
                if (t >= this.gens) {
                    return {done: true, value: undefined};
                }
                let out: IteratorResult<Coord> = {done: false, value: new Coord(t, x, y)};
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
            // arrow function so it uses the `this` context of the Grid
            next: () => {
                if (t >= this.gens) {
                    return {done: true, value: undefined};
                }
                let out: IteratorResult<T> = {done: false, value: this.get(t, x, y)};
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

}


export class GridSlice<T> implements GridLike<T> {

    grid: Grid<T>;
    start: Coord;
    end: Coord;

    width: number;
    height: number;
    gens: number;

    constructor(grid: Grid<T> | GridSlice<T>, start: Coord, end: Coord) {
        if (grid instanceof GridSlice) {
            start = start.add(grid.start);
            end = end.add(grid.start);
            grid = grid.grid;
        }
        this.grid = grid;
        this.start = start;
        this.end = end;
        this.width = this.end.x - this.start.x;
        this.height = this.end.y - this.start.y;
        this.gens = this.end.t - this.start.t;
    }

    get data(): T[][][] {
        let out: T[][][] = [];
        for (let t = 0; t < this.gens; t++) {
            let layer: T[][] = [];
            for (let y = 0; y < this.height; y++) {
                let fullRow = this.grid.data[t + this.start.t][y + this.start.y];
                layer.push(fullRow.slice(this.start.x, this.end.x));
            }
            out.push(layer);
        }
        return out;
    }

    copy(): GridSlice<T> {
        return new GridSlice(this.grid, this.start.copy(), this.end.copy());
    }

    eq(other: GridLike<T>): boolean {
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

    isInBounds(t: number, x: number, y: number): boolean;
    isInBounds(x: number, y: number): boolean;
    isInBounds(coord: CoordLike): boolean;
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
    get(coord: CoordLike): T;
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
        return this.grid.data[t + this.start.t][y + this.start.y][x + this.start.x];
    }

    getAllowOOB(t: number, x: number, y: number): T | undefined;
    getAllowOOB(coord: CoordLike): T | undefined;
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
            return this.grid.data[t + this.start.t][y + this.start.y][x + this.start.x];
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
        this.grid.data[t + this.start.t][y + this.start.y][x + this.start.x] = value;
    }

    entries(): IterableIterator<[Coord, T]> {
        let t = 0;
        let x = 0;
        let y = 0;
        return {
            [Symbol.iterator]() {
                return this;
            },
            // arrow function so it uses the `this` context of the Grid
            next: () => {
                if (t >= this.gens) {
                    return {done: true, value: undefined};
                }
                let pos = new Coord(t, x, y);
                let out: IteratorResult<[Coord, T]> = {done: false, value: [pos, this.get(pos)]};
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
            // arrow function so it uses the `this` context of the Grid
            next: () => {
                if (t >= this.gens) {
                    return {done: true, value: undefined};
                }
                let out: IteratorResult<Coord> = {done: false, value: new Coord(t, x, y)};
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
            // arrow function so it uses the `this` context of the Grid
            next: () => {
                if (t >= this.gens) {
                    return {done: true, value: undefined};
                }
                let out: IteratorResult<T> = {done: false, value: this.get(t, x, y)};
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

    flipHorizontal(): void {
        for (let t = 0; t < this.gens; t++) {
            for (let y = 0; y < this.height; y++) {
                for (let x = 0; x < this.width / 2; x++) {
                    let left = this.get(t, x, y);
                    let right = this.get(t, this.width - x - 1, y);
                    this.set(t, x, y, right);
                    this.set(t, this.width - x - 1, y, left);
                }
            }
        }
    }

    flipVertical(): void {
        for (let t = 0; t < this.gens; t++) {
            for (let x = 0; x < this.width; x++) {
                for (let y = 0; y < this.height / 2; y++) {
                    let top = this.get(t, x, y);
                    let bottom = this.get(t, x, this.height - y - 1);
                    this.set(t, x, y, bottom);
                    this.set(t, x, this.height - y - 1, top);
                }
            }
        }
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
        for (let t = 0; t < this.gens; t++) {
            for (let y = 0; y < this.height; y++) {
                for (let x = 0; x < this.width; x++) {
                    if (y > x) {
                        continue;
                    }
                    let upperRight = this.get(t, x, y);
                    let lowerLeft = this.get(t, y, x);
                    this.set(t, x, y, lowerLeft);
                    this.set(t, this.width - x - 1, y, upperRight);
                }
            }
        }
    }

    flipAntiDiagonal(): void {
        this.flipDiagonal()
        this.rotate180();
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
        for (let coord of this.searchOrder) {
            out.push(`${coord.t} ${coord.x} ${coord.y}`);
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

    grid: Grid<string> = new Grid();

    xOffset: number = 0;
    yOffset: number = 0;

    toString(): string {
        return [
            `grid: ${this.grid.width * this.grid.height * this.grid.gens}`,
            ...this.grid.data.flatMap(layer => {
                return [
                    ...layer.map(row => row.join(' ')),
                    ``,
                ];
            }),
            ``,
            `x_offset = ${this.xOffset}`,
            `y_offset = ${this.yOffset}`,
            ``,
        ].join('\n');
    }

}


export class ULP {

    readonly maxStates: number;

    varCount: number = 0;

    clauseFuncs: ClauseFunc[] = [];
    ruleFuncIndex: number = 0;
    clauses: Clause[] = [];

    grid: Grid<Cell>;
    editorData: EditorData | undefined = undefined;

    options: Options;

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

    getRuleFunc(): ClauseFunc {
        return this.clauseFuncs[this.ruleFuncIndex];
    }

    getNewVar(): number {
        return this.maxStates + (this.varCount++);
    }

    addLookupTableClauseFunc(varCount: number): LookupTableClauseFunc {
        let out = new LookupTableClauseFunc(this, varCount);
        this.clauseFuncs.push(out);
        return out;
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

    addClause(func: ClauseFunc, data: number[]): Clause {
        let out = new Clause(this, func, data);
        this.clauses.push(out);
        return out;
    }

    reassign(from: Cell, to: Cell): void {
        if (from < this.maxStates) {
            if (to < this.maxStates) {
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
        for (let [coord, cell] of this.grid.entries()) {
            if (cell === from) {
                this.grid.set(coord, to);
            }
        }
    }

    setVar(cell: Cell, value: Cell): void {
        this.reassign(cell, value);
    }

    bindVars(x: Cell, y: Cell): void {
        this.reassign(x, y);
    }

    removeUnusedVars(): void {
        this.varCount = 0;
        let mapping: {[key: number]: number} = {};
        for (let i = 0; i < this.maxStates; i++) {
            mapping[i] = i;
        }
        for (let [coord, cell] of this.grid.entries()) {
            let newCell: number;
            if (cell in mapping) {
                newCell = mapping[cell];
            } else {
                let value = this.getNewVar();
                newCell = value;
                mapping[cell] = value;
            }
            this.grid.set(coord, newCell);
        }
        for (let clause of this.clauses) {
            for (let i = 0; i < clause.data.length; i++) {
                let cell = clause.data[i];
                if (cell in mapping) {
                    clause.data[i] = mapping[cell];
                } else {
                    let value = this.getNewVar();
                    clause.data[i] = value;
                    mapping[cell] = value;
                }
            }
        }
    }

    normalize(): void {
        this.removeUnusedVars();
    }

    applyWrap(dx: number, dy: number): void {
        let grid = this.grid;
        grid.expand({end: 1}, () => this.getNewVar());
        for (let endY = 0; endY < grid.height; endY++) {
            for (let endX = 0; endX < grid.width; endX++) {
                let startX = endX - dx;
                let startY = endY - dy;
                if (!grid.isInBounds(0, startX, startY)) {
                    // this cell doesn't exist at the start so it must be 0
                    grid.set(grid.gens - 1, endX, endY, OFF);
                } else {
                    // bind the start and end together
                    this.reassign(grid.get(0, startX, startY), grid.get(grid.gens - 1, endX, endY));
                }
            }
        }
        for (let startY = 0; startY < grid.height; startY++) {
            for (let startX = 0; startX < grid.width; startX++) {
                let endX = startX + dx;
                let endY = startY + dy;
                if (endX < 0 || endX >= grid.width || endY < 0 || endY >= grid.height) {
                    // this cell doesn't exist at the end so it must be 0
                    grid.set(0, startX, startY, OFF);
                }
            }
        }
    }

}


export type Blocked = {
    [block: string]: {
        keys: { [key: string]: string },
        blocks: { [block: string]: string[] }
    }
};

function parseBlocked(file: string): Blocked {
    let out: Blocked = {};
    let lines = file.split("\n").map((s) => s.replace(/\s+/g, " ").replace(/\b\s+\b/g, "\t").replaceAll(" ", "").replaceAll("\t", " ")).filter((s) => s);
    let current_block = "", current_subblock = "";
    out[current_block] = { keys: {}, blocks: {} };
    for (let line of lines) {
        if (/^\[\w+\]$/.test(line)) {
            current_block = line.slice(1, line.length-1);
            out[current_block] = { keys: {}, blocks: {} };
            current_subblock = "";
        }
        else if (/^\w+:/.test(line)) {
            current_subblock = line.slice(0, line.indexOf(":"));
            out[current_block].blocks[current_subblock] = [];
        }
        else if (current_subblock == "") {
            out[current_block].keys[line.slice(0, line.indexOf("="))] = line.slice(line.indexOf("=")+1);
        }
        else {
            out[current_block].blocks[current_subblock].push(line);
        }
    }
    return out;
}

function parseClauseFunc(ulp: ULP, cf: string) {
    let [a, b, ...c] = cf.split(" ");
    if (b === "lookup_table") {
        let lut = ulp.addLookupTableClauseFunc(parseInt(a));
        if (c.length !== lut.table.length) throw new XLSError(`Incorrect number of looukp_table entries: expected ${lut.table.length}, got ${c.length}`);
        lut.table = c.map((i) => parseInt(i));
    }
    else {
        throw new XLSError(`Unrecognized clause func: ${b}`);
    }
}

function parseClause(ulp: ULP, clause: string) {
    let [a, ...b] = clause.split(" ");
    ulp.addClause(ulp.clauseFuncs[parseInt(a)], b.map((i) => parseInt(i)));
}

function parseOptions(dest: Options, options: { [key: string]: string }) {
    // TODO
}

export function parseULP(file: string): ULP {
    file = file.replace(/\r?\n|\r/g, "\n").replace(/#.*/gm, "");
    const blocks = parseBlocked(file);
    let ulp = new ULP(parseInt(blocks[""].keys.max_states));
    ulp.varCount = parseInt(blocks.GRAPH.keys.var_count);
    for (let cf of blocks.GRAPH.blocks.funcs) parseClauseFunc(ulp, cf);
    for (let clause of blocks.GRAPH.blocks.clauses) parseClause(ulp, clause);
    ulp.grid.expand({
        right: parseInt(blocks.GRID.keys.width),
        bottom: parseInt(blocks.GRID.keys.height),
        end: parseInt(blocks.GRID.keys.gens)
    }, 0);
    for (let t = 0; t < ulp.grid.gens; t++) for (let y = 0; y < ulp.grid.height; y++) for (let x = 0; x < ulp.grid.width; x++) ulp.grid.set(t, x, y, parseInt(blocks.GRID.blocks.data[y+t*ulp.grid.height].split(" ")[x]));
    parseOptions(ulp.options, blocks.OPTIONS.keys);
    return ulp;
}
