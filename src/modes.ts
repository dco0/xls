
export function periodicMode(dx: number, dy: number, period: number, width: number, height: number): string {
    let temp = dx;
    dx = -dy;
    dy = -temp;
    return '\n' + `
grid.width = ${width}
grid.height = ${height}
grid.gens = ${period}
grid.apply_wrap(${dx}, ${dy})
set_periodic(${dx}, ${dy}, ${period})
set_check_early_exhaustion(true)
    `.trim() + '\n';
}
