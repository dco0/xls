
import * as fs from 'node:fs/promises';
import {normalize, join} from 'node:path';
import {execSync} from 'node:child_process';

import {parseSpeed} from '../lifeweb/lib/index.js';

import {XLSError, ULP} from './base.js';
import {runScript, runScriptFromFile} from './scripts_old.js';
import {periodicMode} from './modes.js';


const HELP_PREFIX = `
XLS (eXtensible Life Search) is a search program for cellular automata.
If you don't know what that means, see https://conwaylife.com/.

There are two ways to use this program.

The first way is to use a script:
    ./xls script <file path>
This executes that XLS script and search for the thing it specifies.

The second is to use a preset mode, this is typically the one you
want to do for simple searches:
    ./xls <rule> <mode> <args>
    ./xls <minrule> <maxrule> <mode> <args>

Preset modes:

    periodic <speed> <width> <height>
        Searches for a periodic pattern of the given speed where all phases
        (including the translated phase at the end of the period) fit within
        a width by height box.

In all usages, options can be provided by prefixing them with a hyphen.

Options:
`.trim();

type BaseOption<Name extends string> = {name: Name, desc: string, aliases: string[]};
type FlagOption<Name extends string = string> = BaseOption<Name> & {type: 'flag'};
type BooleanOption<Name extends string = string> = BaseOption<Name> & {type: 'boolean'};
type NumberOption<Name extends string = string> = BaseOption<Name> & {type: 'number'};
type StringOption<Name extends string = string> = BaseOption<Name> & {type: 'string'};
type ValidatorResult<T> = {isError: false, value: T} | {isError: true, type: string, reason: string};
type Validator<T> = (value: string) => ValidatorResult<T> | Promise<ValidatorResult<T>>;
type CustomOption<Name extends string = string, Type = unknown> = BaseOption<Name> & {type: 'custom', func: Validator<Type>};
type Option<Name extends string = string> = FlagOption<Name> | BooleanOption<Name> | NumberOption<Name> | StringOption<Name> | CustomOption<Name>;

type ValueOfOption<T extends Option> =
    T extends FlagOption ? true :
    T extends BooleanOption ? boolean :
    T extends NumberOption ? number :
    T extends StringOption ? string :
    T extends CustomOption<string, infer T> ? T :
    never
;

function flagOption<Name extends string>(name: Name, desc: string, aliases: string[] = []): FlagOption<Name> {
    return {name, desc, aliases, type: 'flag'};
}

function booleanOption<Name extends string>(name: Name, desc: string, aliases: string[] = []): BooleanOption<Name> {
    return {name, desc, aliases, type: 'boolean'};
}

function numberOption<Name extends string>(name: Name, desc: string, aliases: string[] = []): NumberOption<Name> {
    return {name, desc, aliases, type: 'number'};
}

function stringOption<Name extends string>(name: Name, desc: string, aliases: string[] = []): StringOption<Name> {
    return {name, desc, aliases, type: 'string'};
}

function customOption<Name extends string, Type>(name: Name, func: Validator<Type>, desc: string, aliases: string[] = []): CustomOption<Name, Type> {
    return {name, desc, aliases, type: 'custom', func};
}

const OPTIONS = [

    flagOption('help', 'Prints this help message', ['h']),

    numberOption('debug', `Sets the debug level`, ['d']),

    flagOption('gdb', 'Run gdb when running it'),
    flagOption('no-optimize', 'Disable optimization'),
    flagOption('asan', 'Enable address sanitizer'),
    flagOption('ubsan', 'Enable undefined behavior sanitizer'),

    stringOption('file', 'Set a file to write the output to', ['f']),

] as const;

type OptionData = typeof OPTIONS;
type OptionKey = OptionData[number]['name'];
type ParsedOptions = {[K in OptionKey]?: ValueOfOption<Extract<OptionData[number], {name: K}>>};

let optionsWithAliases: {[key: string]: Option} = {};
for (let value of OPTIONS) {
    optionsWithAliases[value.name] = value;
    for (let alias of value.aliases) {
        optionsWithAliases[alias] = value;
    }
}

let options: ParsedOptions = {};
let posArgs: string[] = [];

for (let i = 2; i < process.argv.length; i++) {
    let arg = process.argv[i];
    if (!arg.match(/^-[-a-zA-Z0-9]/)) {
        posArgs.push(arg);
        continue;
    }
    let value: string | undefined;
    if (arg.includes('=')) {
        let index = arg.indexOf('=');
        value = arg.slice(index + 1);
        arg = arg.slice(0, index);
    } else {
        value = undefined;
    }
    let originalArg = arg;
    arg = arg.toLowerCase();
    while (arg.startsWith('-')) {
        arg = arg.slice(1);
    }
    let argData = optionsWithAliases[arg];
    if (argData === undefined) {
        throw new XLSError(`Unrecognized option: '${arg}'`);
    }
    let key = argData.name;
    if (argData.type === 'flag') {
        if (value !== undefined) {
            throw new XLSError(`Cannot provide value for argument ${originalArg}, is a flag argument`);
        }
        // @ts-ignore
        options[key] = true;
    } else if (value === undefined) {
        throw new XLSError(`No value provided for argument ${originalArg} (to provide it, do '${originalArg}=<value>', not '${originalArg} value')`);
    } else if (argData.type === 'boolean') {
        if (value !== 'true' && value !== 'false') {
            throw new XLSError(`Invalid value for argument ${originalArg}, expected 'true' or 'false'`);
        }
        // @ts-ignore
        options[key] = value === 'true';
    } else if (argData.type === 'string') {
        // @ts-ignore
        options[key] = value;
    } else if (argData.type === 'number') {
        let num = Number(value);
        if (Number.isNaN(num)) {
            throw new XLSError(`Invalid numeric value for ${originalArg}: '${value}'`);
        }
        // @ts-ignore
        options[key] = num;
    } else if (argData.type === 'custom') {
        let out = await argData.func(value);
        if (out.isError) {
            throw new XLSError(`Invalid value for ${originalArg}: '${value}' (expected ${out.type}, ${out.reason})`);
        }
        // @ts-ignore
        options[key] = out.value;
    } else {
        throw new Error(`This error should not occur (invalid option: ${argData satisfies never})`);
    }
}

if (options.help) {
    let msg = HELP_PREFIX;
    for (let option of OPTIONS) {
        msg += `\n\n`;
        let line = ' '.repeat(4);
        for (let alias of option.aliases) {
            if (alias.length === 1) {
                line += `-${alias}, `;
            } else {
                line += `--${alias}, `;
            }
        }
        line += `--${option.name}`;
        if (option.type !== 'flag') {
            line += `=<${option.type}>`;
        }
        line += `:`;
        for (let word of option.desc.split(' ')) {
            let oldLine = line;
            line += ' ' + word;
            if (line.length > 80) {
                msg += `\n` + oldLine;
                line = ' '.repeat(8) + word;
            }
        }
        msg += line;
    }
    msg += `\n`;
    console.log(msg);
    process.exit(0);
}


const BASE_PATH = normalize(join(import.meta.dirname, '..'));
function getPath(path: string): string {
    return normalize(join(BASE_PATH, path));
}

async function searchForULP(ulp: ULP): Promise<void> {
    await fs.writeFile(getPath('search.ulp'), ulp.toString());
    let makeCmd = `make -f ${getPath('cpp/Makefile')}`;
    makeCmd += ` DEBUG_LEVEL=${options['debug'] ?? 0}`;
    if (options['asan']) {
        makeCmd += ` ASAN=1`;
    }
    if (options['ubsan']) {
        makeCmd += ` UBSAN=1`;
    }
    if (options['no-optimize']) {
        makeCmd += ` NO_OPTIMIZE=1`;
    }
    makeCmd += ` main`;
    try {
        execSync(`(cd ${BASE_PATH}; ${makeCmd})`, {stdio: ['inherit', 'ignore', 'inherit']});
    } catch (error) {
        process.exit(1);
    }
    let runCmd = `${getPath('.xls_compiled')} '${getPath('search.ulp')}'`;
    if (options['gdb']) {
        runCmd = `gdb --args ${runCmd}`;
        if (options['file']) {
            throw new XLSError(`Cannot have 'gdb' and 'file' options at the same time`);
        }
    } else {
        if (options['file']) {
            runCmd = `stdbuf -oL ${runCmd} | tee '${options['file']}'`;
        }
    }
    try {
        execSync(runCmd, {stdio: 'inherit'});
    } catch (error) {
        // do nothing, the error will log to stderr anyway
        return;
    }
}


if (posArgs[0] === 'script') {
    if (posArgs.length !== 2) {
        throw new XLSError(`Invalid number of arguments for script mode (expected 2, got ${posArgs.length})`);
    }
    let ulp = await runScriptFromFile(posArgs[1]);
    await searchForULP(ulp);
    process.exit(0);
}


const MODES = ['periodic'];

let minRule = posArgs[0];
let maxRule: string | undefined = undefined;
let mode = posArgs[1];
posArgs = posArgs.slice(2);
if (!MODES.includes(mode)) {
    maxRule = mode;
    mode = posArgs[0];
    posArgs = posArgs.slice(1);
}

let script: string;

if (mode === 'periodic') {

    if (posArgs.length !== 3) {
        throw new XLSError(`Expected 3 positional arguments for periodic mode, got ${posArgs.length} arguments`);
    }
    let {dx, dy, period} = parseSpeed(posArgs[0]);
    let width = Number(posArgs[1]);
    if (!Number.isInteger(width) || width < 0) {
        throw new XLSError(`Invalid width: '${posArgs[1]}'`);
    }
    let height = Number(posArgs[2]);
    if (!Number.isInteger(height) || height < 0) {
        throw new XLSError(`Invalid width: '${posArgs[1]}'`);
    }
    script = periodicMode(dx, dy, period, width, height);

} else {
    throw new XLSError(`Invalid mode: '${mode}'`);
}

if (maxRule !== undefined) {
    script = `set_rule("${minRule}", "${maxRule}");\n${script}`;
} else {
    script = `set_rule("${minRule}");\n${script}`;
}

let ulp = await runScript(script);
await searchForULP(ulp);
