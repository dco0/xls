
#pragma once

#include <stddef.h>
#include <errno.h>
#include <stdint.h>
#include <inttypes.h>
#include <ctype.h>
#include <string.h>
#include <stdlib.h>
#include <stdio.h>
#include <stdarg.h>
#include <optional>
#include <map>

#include "base.cpp"
#include "grid.cpp"


class Graph {

public:

    uint64_t max_states = 0;

    size_t var_count = 0;
    Variable** vars = nullptr;

    size_t func_count = 0;
    ClauseFunc** funcs = nullptr;
    size_t rule_func_index = 0;

    size_t clause_count = 0;
    Clause** clauses = nullptr;

    ~Graph() {
        if (vars != nullptr) {
            for (size_t i = 0; i < var_count; i++) {
                safe_free(vars[i]);
            }
            safe_free(vars);
        }
        if (funcs != nullptr) {
            for (size_t i = 0; i < func_count; i++) {
                safe_free(funcs[i]);
            }
            safe_free(funcs);
        }
        if (clauses != nullptr) {
            for (size_t i = 0; i < clause_count; i++) {
                safe_free(clauses[i]);
            }
            safe_free(clauses);
        }
    }

    inline bool gc_is_var(GridCell cell) const {
        return cell >= max_states;
    }

    const GridCell* get_rule_func() const {
        ClauseFunc* func = funcs[rule_func_index];
        if (func->var_count != 10) {
            error("Rule function must have 10 inputs");
        }
        if (func->type != ClauseFunc::Type::LOOKUP_TABLE) {
            error("Rule function must be a lookup table");
        }
        return const_cast<const GridCell*>(func->data.lookup_table.table);
    }

    bool is_multi_rule() const {
        const GridCell* data = get_rule_func();
        for (int i = 0; i < 1024; i++) {
            if (data[i] >= max_states) {
                return true;
            }
        }
        return false;
    }

};


struct Options {

    enum class Backend {NONE, CNF, VLS};
    Backend backend = Backend::NONE;

    size_t search_order_list_len = 0;
    // format: t, x, y
    size_t (*search_order_list)[3] = nullptr;

    bool periodic = false;
    int64_t periodic_dx = 0;
    int64_t periodic_dy = 0;
    uint64_t periodic_period = 0;
    bool check_early_exhaustion = false;

    char* after_rule_text = nullptr;
    bool show_solutions = true;
    optional<uint64_t> max_solutions = nullopt;
    bool show_max_partials = true;
    double reporting_interval = 1.0;
    double max_partial_reporting_interval = 1.0;

    ~Options() {
        if (search_order_list != nullptr) {
            safe_free(search_order_list);
        }
        if (after_rule_text != nullptr) {
            safe_free(after_rule_text);
        }
    }

};


class ULP {

public:

    Graph* graph;

    Grid grid = Grid(0, 0, 0);

    Options& options;

    ULP(Graph* graph, Options& options) : options(options) {
        this->graph = graph;
    }

    // UNFINISHED
    // // copy constructor
    // ULP(const ULP& other) : options(other.options) {
    //     // first the simple stuff
    //     multi_rule = other.multi_rule;
    //     max_states = other.max_states;
    //     var_count = other.var_count;
    //     func_count = other.func_count;
    //     funcs = safe_malloc<ClauseFunc*>(func_count);
    //     for (size_t i = 0; i < func_count; i++) {
    //         funcs[i] = other.funcs[i]->copy_allocating();
    //     }
    //     rule_func_index = other.rule_func_index;
    //     clause_count = other.clause_count;
    //     grid = other.grid;
    //     // now allocate them
    //     vars = safe_malloc<Variable*>(var_count);
    //     for (size_t i = 0; i < var_count; i++) {
    //         Variable* other_var = other.vars[i];
    //         Variable* var = safe_malloc<Variable>(1, sizeof(Variable) + other_var->use_count * sizeof(VarUse));
    //     }
    //     clauses = safe_malloc<Clause*>(clause_count);
    //     rule_func_index = other.rule_func_index;
    //     clause_count = other.clause_count;
    // }

    Grid get_search_grid() {
        // copy assignment
        Grid out = grid;
        for (size_t t = 0; t < out.gens; t++) {
            for (size_t y = 0; y < out.height; y++) {
                for (size_t x = 0; x < out.width; x++) {
                    GridCell value = out[t, x, y];
                    if (graph->gc_is_var(value)) {
                        Variable& var = *graph->vars[value];
                        if (var.is_known()) {
                            out[t, x, y] = vv_to_gc(var.value);
                        }
                    }
                }
            }
        }
        return out;
    }

};


class ULPParser {

private:

    ULP& out;
    FILE* file;

public:

    ULPParser(ULP& ulp, FILE* file) : out(ulp) {
        this->file = file;
    }

private:

    void check_ferror() {
        if (ferror(file)) {
            fclose(file);
            error("Could not read ULP (possibly corrupted)");
        }
    }

    long e_ftell() {
        long out = ftell(file);
        if (out == -1L) {
            fclose(file);
            error("ftell() failed while parsing ULP: %s", strerror(errno));
        }
        return out;
    }

    void e_fseek(long offset, int whence) {
        int failed = fseek(file, offset, whence);
        if (failed != 0) {
            fclose(file);
            error("fseek() failed while parsing ULP: %s", strerror(errno));
        }
    }

    int _get_ulp_error_line() {
        long error_pos = e_ftell();
        e_fseek(0, SEEK_SET);
        int out = 1;
        while (true) {
            long current_pos = e_ftell();
            if (current_pos >= error_pos) {
                break;
            }
            int c = fgetc(file);
            if (c == EOF) {
                break;
            } else if (c == '\n') {
                out++;
            }
        }
        return out;
    }

    [[gnu::format(printf, 2, 3)]] void _ulp_error(const char* format, ...) {
        fclose(file);
        va_list args;
        va_start(args, format);
        vprintf(format, args);
        va_end(args);
        exit(EXIT_FAILURE);
    }

    #define ulp_error(format, ...) _ulp_error("Invalid ULP (near line %i): " format "\n    at %s:%i\n", _get_ulp_error_line() __VA_OPT__(,) __VA_ARGS__ , __FILE__ , __LINE__);

    int get_format_arg_count(const char* format) {
        int out = 0;
        for (size_t i = 0; format[i] != '\0'; i++) {
            if (format[i] == '%') {
                i++;
                char next = format[i];
                if (!(next == '%' || next == '*' || next == 'n')) {
                    out++;
                }
            }
        }
        return out;
    }

    // we need to add special code for read_item that adds in %n to determine
    // whether the correct number of characters was read for 0-argument format strings
    // we don't need to do this for read_line because that forces it to be a full line

    int read_item_count = 0;

    [[gnu::format(scanf, 2, 3)]] bool _read_item(const char* format, ...) {
        long start_pos = e_ftell();
        // run vfscanf
        va_list args;
        va_start(args, format);
        int value = vfscanf(file, format, args);
        va_end(args);
        if (value == EOF) {
            check_ferror();
            e_fseek(start_pos, SEEK_SET);
            return false;
        }
        int count = get_format_arg_count(format);
        if (value == count) {
            if (count == 0) {
                // subtract 3 because implicit whitespace and %n
                if (read_item_count >= ((int)strlen(format) - 3)) {
                    return true;
                } else {
                    return false;
                }
            } else {
                return true;
            }
        } else {
            e_fseek(start_pos, SEEK_SET);
            return false;
        }
    }

    #define read_item(format, ...) _read_item(" " format "%n" __VA_OPT__(,) __VA_ARGS__ , &read_item_count)

    [[gnu::format(scanf, 2, 3)]] bool read_line(const char* format, ...) {
        long start_pos = e_ftell();
        // run vfscanf
        va_list args;
        va_start(args, format);
        int value = vfscanf(file, format, args);
        va_end(args);
        if (value == EOF) {
            check_ferror();
            e_fseek(start_pos, SEEK_SET);
            return false;
        }
        // printf("Testing '%s': %i out of %i\n", format, value, format_args);
        if (value == get_format_arg_count(format)) {
            // eat trailing whitespace on the line
            // it must find a newline or EOF!
            bool found = false;
            while (true) {
                int c = fgetc(file);
                if (c == EOF) {
                    check_ferror();
                    found = true;
                    break;
                } else if (c == '\n') {
                    ungetc(c, file);
                    found = true;
                    break;
                } else if (isspace(c)) {
                    continue;
                } else {
                    ungetc(c, file);
                    break;
                }
            }
            if (found) {
                return true;
            } else {
                e_fseek(start_pos, SEEK_SET);
                return false;
            }
        } else {
            e_fseek(start_pos, SEEK_SET);
            return false;
        }
    }

    // all these functions return true if no EOF, false if EOF

    bool eat_whitespace() {
        while (true) {
            int c = fgetc(file);
            if (c == EOF) {
                check_ferror();
                // we've reached the end of the file
                return false;
            } else if (isspace(c)) {
                continue;
            } else {
                ungetc(c, file);
                break;
            }
        }
        return true;
    }

    void parse_graph_line() {
        Graph& graph = *this->out.graph;
        size_t v_size;
        if (read_line("max_states = %zu", &v_size)) {
            graph.max_states = v_size;
        } else if (read_line("var_count = %zu", &v_size)) {
            graph.var_count = v_size;
            // realloc behaves like malloc for null pointers
            graph.vars = safe_realloc(graph.vars, v_size);
            // fill in the implicit vars
            for (size_t i = 0; i < graph.max_states; i++) {
                Variable* var = safe_malloc<Variable>(1, sizeof(Variable));
                var->number = i;
                var->value = gc_to_vv(i);
                var->use_count = 0;
                graph.vars[i] = var;
            }
        } else if (read_line("funcs : %zu", &v_size)) {
            if (graph.vars == nullptr) {
                ulp_error("funcs provided before var_count");
            }
            graph.func_count = v_size;
            // realloc behaves like malloc for null pointers
            graph.funcs = safe_realloc<ClauseFunc*>(graph.funcs, v_size);
            for (size_t i = 0; i < v_size; i++) {
                size_t var_count;
                if (!read_item("%zu", &var_count)) {
                    ulp_error("No variable count provided for clause func %zu", i);
                }
                if (read_item("lookup_table")) {
                    size_t len = 1UZ << var_count;
                    ClauseFunc* func = safe_malloc<ClauseFunc>(1, sizeof(ClauseFunc) + len * sizeof(GridCell));
                    func->number = i;
                    func->type = ClauseFunc::Type::LOOKUP_TABLE;
                    func->var_count = var_count;
                    for (size_t i = 0; i < len; i++) {
                        GridCell value;
                        if (!read_item("%zu", &value)) {
                            ulp_error("Lookup table entry %zu for clause func %zu is missing or invalid", value, i);
                        }
                        func->data.lookup_table.table[i] = value;
                    }
                    graph.funcs[i] = func;
                } else {
                    ulp_error("Invalid type for clause func %zu", i);
                }
                if (!read_line("")) {
                    ulp_error("Extra non-whitespace characters at end of clause func");
                }
            }
        } else if (read_line("rule_func_index = %zu", &v_size)) {
            graph.rule_func_index = v_size;
        } else if (read_line("clauses : %zu", &v_size)) {
            if (graph.vars == nullptr) {
                ulp_error("clauses provided before var_count");
            }
            // determine variable use counts first
            long start = e_ftell();
            std::map<size_t, size_t> use_counts;
            for (size_t i = 0; i < v_size; i++) {
                size_t func_number;
                if (!read_item("%zu", &func_number)) {
                    ulp_error("No func number provided for clause %zu", i);
                }
                size_t vars;
                if (!read_item("%zu", &vars)) {
                    ulp_error("No variable count provided for clause %zu", i);
                }
                for (size_t j = 0; j < vars; j++) {
                    size_t value;
                    if (!read_item("%zu", &value)) {
                        ulp_error("Variable %zu for clause %zu is missing or invalid", j, i);
                    }
                    // fine because it will initialize the value to 0 if the key doesn't exist in the map
                    use_counts[value]++;
                }
                if (!read_line("")) {
                    ulp_error("Extra non-whitespace characters at end of clause");
                }
            }
            e_fseek(start, SEEK_SET);
            // now allocate the variables
            for (size_t i = graph.max_states; i < graph.var_count; i++) {
                Variable* var = safe_malloc<Variable>(1, sizeof(Variable) + use_counts[i] * sizeof(VarUse));
                var->number = i;
                var->value = VV_UNKNOWN;
                // set it to 0 so the next part can increment it to track how many have been assigned
                var->use_count = 0;
                graph.vars[i] = var;
            }
            // finally, do the clauses
            graph.clause_count = v_size;
            // realloc behaves like malloc for null pointers
            graph.clauses = safe_realloc(graph.clauses, v_size);
            for (size_t i = 0; i < graph.clause_count; i++) {
                size_t func_number;
                if (!read_item("%zu", &func_number)) {
                    ulp_error("No func number provided for clause %zu", i);
                }
                if (func_number >= graph.func_count) {
                    ulp_error("Invalid func number provided for clause %zu: %zu", i, func_number);
                }
                ClauseFunc* func = graph.funcs[func_number];
                size_t var_count;
                if (!read_item("%zu", &var_count)) {
                    ulp_error("No variable count provided for clause %zu", i);
                }
                Clause* clause = safe_malloc<Clause>(1, sizeof(Clause) + var_count * sizeof(Variable*));
                clause->number = i;
                clause->func = func;
                clause->implication_pointer = nullptr;
                clause->var_count = var_count;
                for (size_t j = 0; j < var_count; j++) {
                    size_t var_number;
                    if (!read_item("%zu", &var_number)) {
                        ulp_error("Variable %zu for clause %zu is missing or invalid", j, i);
                    }
                    Variable* var = graph.vars[var_number];
                    clause->vars[j] = var;
                    if (var_number >= graph.max_states) {
                        VarUse& use = var->uses[var->use_count];
                        use.clause = clause;
                        use.change = POWERS_OF_3[j];
                        var->use_count++;
                    }
                }
                if (!read_line("")) {
                    ulp_error("Extra non-whitespace characters at end of clause func");
                }
                graph.clauses[i] = clause;
            }
        } else {
            ulp_error("Invalid line in [GRAPH]");
        }
    }

    size_t grid_width = 0;
    size_t grid_height = 0;
    size_t grid_gens = 0;

    void parse_grid_line() {
        size_t v_size;
        if (read_line("width = %zu", &v_size)) {
            grid_width = v_size;
        } else if (read_line("height = %zu", &v_size)) {
            grid_height = v_size;
        } else if (read_line("gens = %zu", &v_size)) {
            grid_gens = v_size;
        } else if (read_line("grid : %zu", &v_size)) {
            if (grid_width == 0 || grid_height == 0 || grid_gens == 0) {
                ulp_error("Not all of width, height, and gens are provided before grid data (or are zero)");
            }
            out.grid.~Grid();
            new (&out.grid) Grid(grid_width, grid_height, grid_gens);
            if (out.grid.total_size != v_size) {
                ulp_error("Grid size vs grid list size mismatch (true size is %zu, given size is %zu)", out.grid.total_size, v_size);
            }
            for (size_t i = 0; i < out.grid.total_size; i++) {
                GridCell value;
                if (!read_item("%zu", &value)) {
                    ulp_error("Grid item at index %zu is missing or invalid", i);
                }
                out.grid.data[i] = value;
            }
        } else {
            ulp_error("Invalid line in [GRID]");
        }
    }

    void parse_options_line() {
        Options& options = out.options;
        int v_int;
        double v_double;
        size_t v_size;
        size_t v_size_2;
        size_t v_size_3;
        int64_t v_int64;
        int64_t v_int64_2;
        uint64_t v_uint64;
        char v_str[256];
        if (read_line("backend = %255s", v_str)) {
            if (strcmp(v_str, "cnf") == 0) {
                options.backend = Options::Backend::CNF;
            } else if (strcmp(v_str, "vls") == 0) {
                options.backend = Options::Backend::VLS;
            } else {
                ulp_error("Invalid backend: '%s'", v_str);
            }
        } else if (read_line("search_order_list : %zu", &v_size)) {
            size_t len = v_size;
            options.search_order_list_len = len;
            // realloc behaves like malloc for null pointers
            options.search_order_list = safe_realloc(options.search_order_list, len);
            for (size_t i = 0; i < len; i++) {
                if (!read_line("%zu %zu %zu", &v_size, &v_size_2, &v_size_3)) {
                    ulp_error("Search order list item %zu is missing or invalid", i);
                }
                size_t* item = options.search_order_list[i];
                item[0] = v_size;
                item[1] = v_size_2;
                item[2] = v_size_3;
            }
        } else if (read_line("periodic = ( %" SCNi64 " , %" SCNi64 " ) c / %" SCNu64, &v_int64, &v_int64_2, &v_uint64)) {
            options.periodic = true;
            options.periodic_dx = v_int64;
            options.periodic_dy = v_int64_2;
            options.periodic_period = v_uint64;
        } else if (read_line("check_early_exhaustion = %i", &v_int)) {
            options.check_early_exhaustion = v_int;
        } else if (read_line("after_rule_text = %255s", v_str)) {
            size_t len = strnlen(v_str, 255);
            options.after_rule_text = safe_malloc<char>(len + 1);
            strncpy(options.after_rule_text, v_str, len);
        } else if (read_line("show_solutions = %i", &v_int)) {
            options.show_solutions = v_int;
        } else if (read_line("max_solutions = %zu", &v_uint64)) {
            options.max_solutions = v_uint64;
        } else if (read_line("show_max_partials = %i", &v_int)) {
            options.show_max_partials = v_int;
        } else if (read_line("reporting_interval = %lf", &v_double)) {
            options.reporting_interval = v_double;
        } else if (read_line("max_partial_reporting_interval = %lf", &v_double)) {
            options.max_partial_reporting_interval = v_double;
        } else {
            ulp_error("Invalid line in [OPTIONS]");
        }
    }

public:    

    void parse() {
        enum {NONE, GRAPH, GRID, OPTIONS} section = NONE;
        while (true) {
            if (!eat_whitespace()) {
                break;
            }
            if (read_line("[ GRAPH ]")) {
                section = GRAPH;
            } else if (read_line("[ GRID ]")) {
                section = GRID;
            } else if (read_line("[ OPTIONS ]")) {
                section = OPTIONS;
            } else if (section == GRAPH) {
                parse_graph_line();
            } else if (section == GRID) {
                parse_grid_line();
            } else if (section == OPTIONS) {
                parse_options_line();
            } else {
                ulp_error("Invalid line");
            }
        }
    }

    #undef ulp_error
    #undef check

};
