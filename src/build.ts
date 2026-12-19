
import {isAbsolute, join} from 'node:path';
import * as fs from 'node:fs';

import * as esbuild from 'esbuild';
import minifyLibrary from '@minify-html/node';
let minifyHTML = minifyLibrary.minify;


let devMode = process.argv.includes('dev');

const BASE_PATH = join(import.meta.dirname, '..');

function path(value: string): string {
    return isAbsolute(value) ? value : join(BASE_PATH, value);
}

function exists(file: string): boolean {
    return fs.existsSync(path(file));
}

async function read(file: string): Promise<string> {
    return (await fs.promises.readFile(path(file))).toString('utf-8');
}

async function write(file: string, data: Parameters<(typeof fs)['promises']['writeFile']>[1]): Promise<void> {
    await fs.promises.writeFile(path(file), data);
}

async function copy(from: string, to: string): Promise<void> {
    await fs.promises.copyFile(path(from), path(to));
}

async function mkdir(file: string): Promise<void> {
    await fs.promises.mkdir(path(file));
}


const ESBUILD_OPTIONS: esbuild.BuildOptions = {
    bundle: true,
    format: 'esm',
    // no idea where this comes from
    // it maybe should be (according to caniuse.com saved features)
    // target: ['chrome84', 'edge84', 'safari14.1', 'firefox68', 'opera70'],
    target: ['chrome85', 'edge85', 'safari14.1', 'firefox77', 'opera71'],
    sourcemap: devMode ? 'inline' : false,
    keepNames: devMode,
    external: ['node:path'],
    treeShaking: true,
    minifyIdentifiers: !devMode,
    minifyWhitespace: true,
    minifySyntax: true,
    loader: {
        '.rpf': 'text',
    },
    plugins: [
        {
            name: 'lifeweb-core-alias',
            setup(build) {
                build.onResolve({filter: /\/core\/index\.js$/}, () => ({path: '../lifeweb.js', external: true}));
            },
        },
    ],
};

const MINIFY_HTML_OPTIONS: Parameters<typeof minifyHTML>[1] = {
    minify_css: true,
    minify_js: true,
    keep_html_and_head_opening_tags: true,
    keep_closing_tags: true,
};

async function buildGUI() {
    if (!exists('dist')) {
        await mkdir('dist');
    }
    await write('dist/index.html', minifyHTML(Buffer.from(await read('src/index.html'), 'utf-8'), MINIFY_HTML_OPTIONS).toString('utf-8'));
    await esbuild.build({
        ...ESBUILD_OPTIONS,
        entryPoints: [path('src/index.ts')],
        outfile: path('dist/index.js'),
        treeShaking: false,
    });
}


buildGUI();
