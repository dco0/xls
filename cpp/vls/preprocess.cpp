
#pragma once

#include <stddef.h>
#include <stdint.h>
#include <string.h>
#include <stdlib.h>
#include <stdio.h>
#include <stdarg.h>
#include <alloca.h>
#include <algorithm>

#include "../base/params.cpp"
#include "../base/base.cpp"
#include "../base/ulp.cpp"
#include "../base/rule.cpp"
#include "../base/solutions.cpp"
#include "base.cpp"
#include "implications.cpp"


namespace vls {


class PreClause {

public:

    Clause& real_clause;
    Variable* nw;
    Variable* n;
    Variable* ne;
    Variable* w;
    Variable* c;
    Variable* e;
    Variable* sw;
    Variable* s;
    Variable* se;
    Variable* next;

    PreClause(Clause& clause) : real_clause(clause) {
        if (clause.var_count != 10) {
            error("Creation of PreClause with clause whose variable count is not 10 (it is %zu)", clause.var_count);
        }
        next = clause.vars[0];
        se = clause.vars[1];
        e = clause.vars[2];
        ne = clause.vars[3];
        s = clause.vars[4];
        c = clause.vars[5];
        n = clause.vars[6];
        sw = clause.vars[7];
        w = clause.vars[8];
        nw = clause.vars[9];
    }

    PreClause(Clause& clause, Variable* nw, Variable* n, Variable* ne, Variable* w, Variable* c, Variable* e, Variable* sw, Variable* s, Variable* se, Variable* next) : real_clause(clause) {
        this->nw = nw;
        this->n = n;
        this->ne = ne;
        this->w = w;
        this->c = c;
        this->e = e;
        this->sw = sw;
        this->s = s;
        this->se = se;
        this->next = next;
    }

    PreClause(const PreClause& clause) : real_clause(clause.real_clause) {
        this->nw = clause.nw;
        this->n = clause.n;
        this->ne = clause.ne;
        this->w = clause.w;
        this->c = clause.c;
        this->e = clause.e;
        this->sw = clause.sw;
        this->s = clause.s;
        this->se = clause.se;
        this->next = clause.next;
    }

    size_t get_number() {
        return real_clause.number;
    }

    bool operator==(const PreClause& other) const {
        return nw == other.nw
            && n == other.n
            && ne == other.ne
            && w == other.w
            && c == other.c
            && e == other.e
            && sw == other.sw
            && s == other.s
            && se == other.se
            && next == other.next
        ;
    }

    template<auto Member> 
    bool eq_except_for(const PreClause& other) const {
        #define check_field(field) \
            ((Member == &PreClause::field) ? (this->field != other.field) : (this->field == other.field))
        return check_field(nw)
            && check_field(n)
            && check_field(ne)
            && check_field(w)
            && check_field(c)
            && check_field(e)
            && check_field(sw)
            && check_field(s)
            && check_field(se)
            && check_field(next)
        ;
        #undef check_field
    }

    #define create_clause_transformer(name, map_nw, map_n, map_ne, map_w, map_c, map_e, map_sw, map_s, map_se, map_next) \
        PreClause name() const { \
            PreClause out = PreClause(real_clause); \
            out.map_nw = nw; \
            out.map_n = n; \
            out.map_ne = ne; \
            out.map_w = w; \
            out.map_c = c; \
            out.map_e = e; \
            out.map_sw = sw; \
            out.map_s = s; \
            out.map_se = se; \
            out.map_next = next; \
            return out; \
        }
    create_clause_transformer(flip_horizontal, ne, n, nw, e, c, w, se, s, sw, next)
    create_clause_transformer(flip_vertical, sw, s, se, w, c, e, nw, n, ne, next)
    create_clause_transformer(rotate_left, sw, w, nw, s, c, n, se, e, ne, next)
    create_clause_transformer(rotate_right, ne, e, se, n, c, s, nw, w, sw, next)
    create_clause_transformer(rotate_180, se, s, sw, e, c, w, ne, n, nw, next)
    create_clause_transformer(flip_diagonal, nw, w, sw, n, c, s, ne, e, se, next)
    create_clause_transformer(flip_anti_diagonal, se, e, ne, s, c, n, sw, w, nw, next)
    #undef create_clause_transformer

};


class Preprocessor {

private:

    ULP& ulp;
    Graph& graph;

public:

    Preprocessor(ULP& ulp) : ulp(ulp), graph(*ulp.graph) {
        // do nothing
    }

private:

    size_t current_iteration;

    const char* current_step;

    [[noreturn]] void contradiction(const char* format, ...) {
        search->print_grid(stdout);
        real_printf("Contradiction found in preprocessing (in step %s in iteration %zu):\n", current_step, current_iteration);
        va_list args;
        va_start(args, format);
        vprintf(format, args);
        va_end(args);
        exit(EXIT_SUCCESS);
    }

    bool changes_made = false;

    #define start_step() \
        do { \
            current_step = __func__; \
            debug(2, printf("Running step %s\n", current_step)); \
            inc_debug_depth(); \
        } while (0);

    #define end_step() \
        do { \
            dec_debug_depth(); \
            current_step = nullptr; \
        } while (0)

    void _alias_variable_to_known(Variable& var, Variable& alias_to) {
        debug(2, printf("Aliasing variable %zu to known variable %zu\n", var.number, alias_to.number));
        changes_made = true;
        for (size_t i = 0; i < ulp.grid.total_size; i++) {
            GridCell cell = ulp.grid.data[i];
            if (cell == var.number) {
                cell = alias_to.number;
            } else if (cell > var.number) {
                cell--;
            }
            ulp.grid.data[i] = cell;
        }
        for (size_t i = 0; i < graph.clause_count; i++) {
            Clause& clause = *graph.clauses[i];
            for (size_t i = 0; i < clause.var_count; i++) {
                if (clause.vars[i] == &var) {
                    clause.vars[i] = &alias_to;
                }
            }
            init_clause_implication_tr(clause);
        }
        for (size_t i = var.number; i < graph.var_count - 1; i++) {
            graph.vars[i] = graph.vars[i + 1];
            graph.vars[i]->number--;
        }
        safe_free(&var);
        graph.var_count--;
    }

    void alias_variable(Variable& var, Variable& alias_to) {
        if (alias_to.number < graph.max_states) {
            _alias_variable_to_known(var, alias_to);
            return;
        }
        if (var.number > alias_to.number) {
            alias_variable(alias_to, var);
            return;
        }
        debug(2, printf("Aliasing variable %zu to variable %zu\n", var.number, alias_to.number));
        changes_made = true;
        Variable* new_var = safe_malloc<Variable>(1, sizeof(Variable) + (var.use_count + alias_to.use_count) * sizeof(VarUse));
        new_var->number = var.number;
        new_var->value = VV_UNKNOWN;
        new_var->use_count = var.use_count + alias_to.use_count;
        for (size_t i = 0; i < var.use_count; i++) {
            new_var->uses[i] = var.uses[i];
        }
        for (size_t i = 0; i < alias_to.use_count; i++) {
            new_var->uses[i + var.use_count] = var.uses[i];
        }
        for (size_t i = 0; i < ulp.grid.total_size; i++) {
            GridCell cell = ulp.grid.data[i];
            if (cell == var.number || cell == alias_to.number) {
                cell = alias_to.number;
            } else if (cell > alias_to.number) {
                cell--;
            }
            ulp.grid.data[i] = cell;
        }
        for (size_t i = 0; i < graph.clause_count; i++) {
            Clause& clause = *graph.clauses[i];
            for (size_t j = 0; j < clause.var_count; j++) {
                if (clause.vars[j] == &var || clause.vars[j] == &alias_to) {
                    clause.vars[j] = new_var;
                }
            }
            init_clause_implication_tr(clause);
        }
        graph.vars[var.number] = new_var;
        safe_free(&var);
        for (size_t i = alias_to.number; i < graph.var_count - 1; i++) {
            graph.vars[i] = graph.vars[i + 1];
            graph.vars[i]->number--;
        }
        graph.var_count--;
        safe_free(&alias_to);
    }

    void remove_var_use(Variable& var, size_t i) {
        changes_made = true;
        for (size_t j = i; j < var.use_count - 1; j++) {
            var.uses[j] = var.uses[j + 1];
        }
        var.use_count--;
    }

    void remove_clause(Clause& clause) {
        changes_made = true;
        debug(2, printf("Removing clause %zu\n", clause.number));
        for (size_t i = 0; i < clause.var_count; i++) {
            Variable& var = *clause.vars[i];
            for (size_t j = 0; j < var.use_count; j++) {
                if (var.uses[j].clause == &clause) {
                    remove_var_use(var, j);
                    // we neeed to subtract 1 here so the loop doesn't skip a use
                    j--;
                }
            }
        }
        for (size_t i = clause.number; i < graph.clause_count - 1; i++) {
            graph.clauses[i] = graph.clauses[i + 1];
            graph.clauses[i]->number--;
        }
        graph.clause_count--;
        safe_free(&clause);
    }

    void normalize_cells() {
        start_step();
        // runs several normalization steps
        // start at max_states to avoid running on the known vars
        for (size_t i = graph.max_states; i < graph.var_count; i++) {
            Variable& var = *graph.vars[i];
            // if the cell has a known value then set it to the corresponding cell
            if (var.value != VV_UNKNOWN) {
                alias_variable(var, *graph.vars[vv_to_gc(var.value)]);
                continue;
            }
            // see if we can combine together any uses
            for (size_t i = 0; i < var.use_count; i++) {
                for (size_t j = i + 1; j < var.use_count; j++) {
                    if (var.uses[i].clause == var.uses[j].clause) {
                        var.uses[i].change += var.uses[j].change;
                        remove_var_use(var, j);
                    }
                }
            }
        }
        end_step();
    }

    void normalize_clauses() {
        start_step();
        // unsure what this is yet
        end_step();
    }

    void normalize() {
        normalize_cells();
        normalize_clauses();
    }

    bool internal_check_implications(Variable& var, VarValue value) {
        debug(2, printf("Checking implications for variable %zu = %i\n", var.number, value));
        inc_debug_depth();
        current_stack.push_frame();
        bool out = set_variable_and_propagate(var, value, true);
        current_stack.pop_and_undo_frame();
        dec_debug_depth();
        return out;
    }

    void check_variable_implications() {
        start_step();
        // go through each cell and try setting it to a value
        // if it's a contradiction, then it must be the OTHER value
        // so we can set it to that!
        for (size_t i = graph.max_states; i < graph.var_count; i++) {
            Variable& var = *graph.vars[i];
            if (var.value != VV_UNKNOWN) {
                continue;
            }
            bool can_be_0 = internal_check_implications(var, 1);
            bool can_be_1 = internal_check_implications(var, 2);
            debug(2, printf("Implications for variable %zu: can_be_0 = %i, can_be_1 = %i\n", var.number, can_be_0, can_be_1));
            if (!can_be_0 && !can_be_1) {
                contradiction("Variable %zu is unsettable\n", var.number);
            } else if (!can_be_0 && can_be_1) {
                changes_made = true;
                set_variable_and_propagate(var, 2, true);
                // reset the stack length to fix dangling pointers caused by set_variable and save space
                current_stack.len = 0;
            } else if (can_be_0 && !can_be_1) {
                changes_made = true;
                set_variable_and_propagate(var, 1, true);
                // reset the stack length to fix dangling pointers caused by set_variable and save space
                current_stack.len = 0;
            } else {
                // do nothing
            }
        }
        end_step();
    }

    void alias_duplicate_variables() {
        start_step();
        // if 2 variables have exactly the same arrangement of clauses
        // then alias them together
        for (size_t i = graph.max_states; i < graph.var_count; i++) {
            Variable& x = *graph.vars[i];
            for (size_t j = graph.max_states; j < i; j++) {
                Variable& y = *graph.vars[j];
                if (x.use_count != y.use_count) {
                    continue;
                }
                bool found = false;
                for (size_t k = 0; k < x.use_count; k++) {
                    VarUse& x_use = x.uses[k];
                    VarUse& y_use = y.uses[k];
                    if (!(x_use.clause == y_use.clause && x_use.change == y_use.change)) {
                        found = true;
                        break;
                    }
                }
                if (!found) {
                    alias_variable(x, y);
                }
            }
        }
        end_step();
    }


    void check_clause_implications() {
        start_step();
        size_t max_vars_in_clause = 0;
        for (size_t i = 0; i < ulp.graph->func_count; i++) {
            max_vars_in_clause = std::max(max_vars_in_clause, ulp.graph->funcs[i]->var_count);
        }
        enum ForcedVarState {
            UNSET,
            EXPECTED_TO_BE,
            CANNOT_BE_SET,
        };
        struct ForcedVarData {
            ForcedVarState state;
            VarValue expected_value;
        };
        ForcedVarData* forced_vars = safe_malloc<ForcedVarData>(max_vars_in_clause);
        // checks implications of clauses and removes them if possible
        for (size_t i = 0; i < graph.clause_count; i++) {
            Clause& clause = *graph.clauses[i];
            // reset the forced var data
            for (size_t i = 0; i < max_vars_in_clause; i++) {
                ForcedVarData& data = forced_vars[i];
                data.state = ForcedVarState::UNSET;
            }
            // go through each possible assignment (mask) of the clause
            // set the forced vars and the is_unsat and can_imply variables
            bool is_unsat = true;
            bool can_imply = false;
            for (size_t mask = 0; mask < ((1 << clause.var_count) - 1); mask++) {
                ImplicTableResult* implic_ptr = get_implication_pointer_for_clause_func(clause.func);
                bool found = false;
                for (size_t j = 0; j < clause.var_count; j++) {
                    VarValue forced_value = clause.vars[j]->value;
                    VarValue value = (((mask >> j) & 1)) + 1;
                    if (forced_value != VV_UNKNOWN && forced_value != value) {
                        found = true;
                        break;
                    }
                    implic_ptr += value * POWERS_OF_3[j];
                }
                if (found) {
                    continue;
                }
                ImplicTableResult full_code = *implic_ptr;
                if (full_code[0] != 0) {
                    can_imply = true;
                }
                if (full_code[0] == 1) {
                    continue;
                } else {
                    is_unsat = false;
                }
                // read the bytecode to determine changes to the forced vars
                for (size_t k = 0; k < full_code.size(); k++) {
                    uint64_t code = full_code[k];
                    while (code != 0) {
                        int instruction = code & INSTRUCTION_BIT_MASK;
                        int cell_pos = instruction & INSTRUCTION_POS_BIT_MASK;
                        VarValue value = instruction >> INSTRUCTION_POS_SIZE;
                        ForcedVarData& data = forced_vars[cell_pos];
                        if (data.state == UNSET) {
                            data.state = EXPECTED_TO_BE;
                            data.expected_value = value;
                        } else if (data.state == EXPECTED_TO_BE) {
                            if (data.expected_value == value) {
                                // do nothing
                            } else {
                                data.state = CANNOT_BE_SET;
                            }
                        } else if (data.state == CANNOT_BE_SET) {
                            // do nothing
                        }
                        code >>= INSTRUCTION_SIZE;
                    }
                }
            }
            if (!can_imply) {
                if (is_unsat) {
                    contradiction("Clause %zu is UNSAT immediately\n", i);
                } else {
                    remove_clause(clause);
                    // so we don't skip one because remove_clause shifts them all backward
                    i--;
                }
            } else {
                for (size_t cell_pos = 0; cell_pos < clause.var_count; cell_pos++) {
                    ForcedVarData& data = forced_vars[cell_pos];
                    if (data.state == EXPECTED_TO_BE) {
                        Variable& var = *clause.vars[cell_pos];
                        set_variable_and_propagate(var, data.expected_value, true);
                    }
                }
            }
        }
        safe_free(forced_vars);
        end_step();
    }

    void merge_duplicate_or_similar_clauses() {
        start_step();
        // looks for clauses that are exactly the same and merges them
        // also looks for clauses where they are the same except for the next value
        // which means that the next cells can be aliased together!
        // when this happens the next pass will take care of merging the clauses
        Transformations valid = rule::get_identity_transforms(ulp);
        for (size_t i = 0; i < graph.clause_count; i++) {
            PreClause x = PreClause(*graph.clauses[i]);
            for (size_t j = i + 1; j < graph.clause_count; j++) {
                PreClause y = PreClause(*graph.clauses[j]);
                // no transformation
                if (x == y) {
                    debug(2, printf("Match found: clause %zu is equal to clause %zu with no transformation\n", x.get_number(), y.get_number()));
                    remove_clause(y.real_clause);
                    // so we don't skip one because remove_clause shifts them all backward
                    i--;
                    continue;
                } else if (x.eq_except_for<&PreClause::next>(y)) {
                    debug(2, printf("Match found: clause %zu has same next as clause %zu with no transformation\n", x.get_number(), y.get_number()));
                    alias_variable(*x.next, *y.next);
                    continue;
                }
                // macro for the rest of the transformations
                #define check(transform) \
                    if (valid.transform) { \
                        PreClause y2 = y.transform(); \
                        if (x == y2) { \
                            debug(2, printf("Match found: clause %zu is equal to clause %zu with transformation "#transform"\n", x.get_number(), y2.get_number())); \
                            remove_clause(y2.real_clause); \
                            /* so we don't skip one because remove_clause shifts them all backward */ \
                            i--; \
                            continue; \
                        } else if (x.eq_except_for<&PreClause::next>(y2)) { \
                            debug(2, printf("Match found: clause %zu has same next as clause %zu with transformation "#transform"\n", x.get_number(), y2.get_number())); \
                            alias_variable(*x.next, *y2.next); \
                            continue; \
                        } \
                    }
                check(flip_horizontal);
                check(flip_vertical);
                check(rotate_left);
                check(rotate_right);
                check(rotate_180);
                check(flip_diagonal);
                check(flip_anti_diagonal);
                #undef check
            }
        }
        end_step();
    }

    #undef start_step
    #undef end_step

public:

    struct Result {
        bool solved;
        size_t iterations;
    };

    Result preprocess() {
        debug(2,
            printf("Preprocessing\n");
        );
        bool found = false;
        size_t iterations = 1;
        for (; iterations < MAX_PREPROCESSING_ITERATIONS; iterations++) {
            debug(2, printf("Running preprocessing iteration %zu\n", iterations));
            current_iteration = iterations;
            changes_made = false;
            inc_debug_depth();
            normalize();
            check_variable_implications();
            normalize();
            alias_duplicate_variables();
            normalize();
            check_clause_implications();
            normalize();
            merge_duplicate_or_similar_clauses();
            normalize();
            dec_debug_depth();
            search->reset_unknown_var_counts();
            if (!changes_made) {
                found = true;
                break;
            }
        }
        if (!found) {
            unexpected_error("Preprocessing did not finish");
        }
        bool solved = false;
        if (graph.var_count <= graph.max_states) {
            solved = true;
            solutions::check(*search, true);
        }
        // move back the stack pointer to save space
        current_stack.len = 0;
        return {
            .solved = solved,
            .iterations = iterations,
        };
    }

};

static auto preprocess() {
    Preprocessor value = Preprocessor(search->ulp);
    return value.preprocess();
}


}
