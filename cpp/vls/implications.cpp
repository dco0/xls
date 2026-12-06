
#pragma once

#include <stddef.h>
#include <limits.h>
#include <stdint.h>
#include <inttypes.h>
#include <string.h>
#include <stdio.h>
#include <utility>
#include <memory>
#include <array>
#include <vector>

#include "../base/params.cpp"
#include "../base/base.cpp"
#include "../base/ulp.cpp"
#include "base.cpp"


namespace vls {


class ImplicState {

private:

    class ValueProxy {
    public:
        uint64_t& value;
        int shift;
        ValueProxy(uint64_t& value, int shift) :
            value(value),
            shift(shift) {}
        ValueProxy& operator=(int set_to) {
            if (set_to == 0) {
                value &= ~((uint64_t)1 << shift);
            } else {
                value |= ((uint64_t)1 << shift);
            }
            return *this;
        }
        operator int() const {
            return (value >> shift) & 1;
        }
    };

public:

    size_t bits;
    size_t len;
    size_t ptr_len;
    std::unique_ptr<uint64_t[]> data;

    ImplicState(size_t bits) {
        this->bits = bits;
        len = 1UZ << bits;
        // ceiling division
        ptr_len = (len + 64 - 1) / 64;
        data = std::make_unique<uint64_t[]>(ptr_len);
    }

    ImplicState(const ImplicState& other) :
        bits(other.bits),
        len(other.len),
        ptr_len(other.ptr_len),
        data(std::make_unique<uint64_t[]>(ptr_len)) {
        memcpy(&data[0], &other.data[0], ptr_len * sizeof(uint64_t));
    }

    ValueProxy operator[](size_t bit) {
        return ValueProxy(data[bit >> 6], bit & 63);
    }

    int operator[](size_t bit) const {
        return (data[bit >> 6] >> (bit & 63)) & 1;
    }

    ImplicState operator&(const ImplicState& other) const {
        if (bits != other.bits) {
            unexpected_error("Cannot AND two implications states with different length;");
        }
        ImplicState out = ImplicState(bits);
        for (size_t i = 0; i < ptr_len; i++) {
            out.data[i] = data[i] & other.data[i];
        }
        return out;
    }

    void operator&=(const ImplicState& other) {
        if (bits != other.bits) {
            unexpected_error("Cannot AND two implications states with different length;");
        }
        for (size_t i = 0; i < ptr_len; i++) {
            data[i] &= other.data[i];
        }
    }

    void print() const {
        for (size_t i = 0; i < len; i++) {
            if (i % 64 == 0) {
                print_line_padding();
            }
            real_printf("%i", (*this)[i]);
            if (i % 64 == 63 || i + 1 == len) {
                real_printf("\n");
            }
        }
    }

    void set_all(int value) {
        uint64_t set_to = value ? UINT64_MAX : 0;
        for (size_t i = 0; i < ptr_len; i++) {
            data[i] = set_to;
        }
    }

    bool is_empty() const {
        for (size_t i = 0; i < ptr_len; i++) {
            if (data[i] != 0) {
                return false;
            }
        }
        return true;
    }

};


// implication bytecode format:
// 6 bit instructions, packed where the first instructions to execute are lower in significance
// instruction format (binary): vvpppp
// where v is the value to set it to, and p is the position index
// this only uses up instructions starting with 01 or 10
// so instruction 000000 is do nothing and stop (there are no further instructions)
// and instruction 000001 means there is a contradiction

static constexpr int INSTRUCTION_SIZE = 6;
static constexpr int INSTRUCTION_POS_SIZE = INSTRUCTION_SIZE - 2;
static constexpr int INSTRUCTION_BIT_MASK = (1 << INSTRUCTION_SIZE) - 1;
static constexpr int INSTRUCTION_POS_BIT_MASK = (1 << INSTRUCTION_POS_SIZE) - 1;
static constexpr int MAX_INSTRUCTIONS_PER_IMPLIC_TABLE_ENTRY_ENTRY = (sizeof((ImplicTableResult{})[0]) * CHAR_BIT) / INSTRUCTION_SIZE;

struct ClauseFuncImplicData {

    const ClauseFunc& func;

    size_t bits;
    size_t len;

    ImplicState full_state;

    // these return the implic state mask for where the cell
    // at position pos in the state is unknown, off, or on, respectively
    std::vector<std::array<ImplicState, 3>> cell_masks;

    uint64_t implication_table_len;
    std::unique_ptr<ImplicTableResult[]> implication_table;

    ClauseFuncImplicData(const ClauseFunc& func, size_t bits) :
        func(func),
        full_state(bits) {
        this->bits = bits;
        len = full_state.len;
        // do full state
        for (size_t i = 0; i < len; i++) {
            if (func.data.lookup_table.table[i] == 1) {
                full_state[i] = 0;
            } else {
                // 1 for both SAT and multi-rule
                full_state[i] = 1;
            }
        }
        debug(4, 
            printf("Implication state for clause func %zu:\n", func.number);
            full_state.print();
        );
        // do cell masks
        for (size_t pos = 0; pos < bits; pos++) {
            cell_masks.push_back({
                ImplicState(bits),
                ImplicState(bits),
                ImplicState(bits),
            });
            cell_masks[pos][0].set_all(1);
            for (size_t i = 0; i < len; i++) {
                cell_masks[pos][gc_to_vv((i >> pos) & 1)][i] = 1;
            }
        }
        // do implication table
        implication_table_len = 1;
        for (size_t i = 0; i < bits; i++) {
            implication_table_len *= 3;
        }
        implication_table = std::make_unique<ImplicTableResult[]>(implication_table_len);
        std::unique_ptr<int[]> cells = std::make_unique<int[]>(bits);
        for (uint64_t i = 0; i < implication_table_len; i++) {
            implication_table[i] = get_implications_for_tr(i, cells.get());
        }
    }

private:

    ImplicTableResult get_implications_for_tr(uint64_t tr, int* cells) {
        // #define DEBUG_THIS_IMPLICATION_TR 29768
        #ifdef DEBUG_THIS_IMPLICATION_TR
        #define test_debug(...) if (tr == DEBUG_THIS_IMPLICATION_TR) { __VA_ARGS__ ; }
        #else
        #define test_debug(...)
        #endif
        test_debug(
            printf("Debugging transition %" PRIu64 ":\n", tr);
            inc_debug_depth();
        );
        // initialize output
        ImplicTableResult out;
        for (size_t i = 0; i < out.size(); i++) {
            out[i] = 0;
        }
        // get the implication state
        uint64_t divide_by = 1;
        for (size_t i = 0; i < bits; i++) {
            cells[i] = (tr / divide_by) % 3;
            divide_by *= 3;
        }
        ImplicState state = full_state;
        for (size_t pos = 0; pos < bits; pos++) {
            state &= cell_masks[pos][cells[pos]];
        }
        // fill in the output
        int out_len = 0;
        int codes_in_current = 0;
        test_debug(
            printf("Initial state:\n");
            state.print();
        );
        for (size_t pos = 0; pos < bits; pos++) {
            ImplicState& mask_0 = cell_masks[pos][gc_to_vv(0)];
            ImplicState& mask_1 = cell_masks[pos][gc_to_vv(1)];
            bool can_be_0 = !(state & mask_0).is_empty();
            bool can_be_1 = !(state & mask_1).is_empty();
            test_debug(printf("pos = %zu, can_be_0 = %i, can_be_1 = %i\n", pos, can_be_0, can_be_1));;
            if (!can_be_0 && !can_be_1) {
                // contradiction
                out[0] = 1;
                test_debug(dec_debug_depth());
                return out;
            } else if (!can_be_0 && can_be_1) {
                if (cells[pos] == VV_UNKNOWN) {
                    if (codes_in_current > MAX_INSTRUCTIONS_PER_IMPLIC_TABLE_ENTRY_ENTRY) {
                        len++;
                        codes_in_current = 1;
                    } else {
                        codes_in_current++;
                    }
                    out[out_len] <<= INSTRUCTION_SIZE;
                    out[out_len] |= (gc_to_vv(1) << INSTRUCTION_POS_SIZE) | pos;
                    test_debug(printf("Adding instruction: %zu", (gc_to_vv(1) << INSTRUCTION_POS_SIZE) | pos));
                }
            } else if (can_be_0 && !can_be_1) {

                if (cells[pos] == VV_UNKNOWN) {
                    if (codes_in_current > MAX_INSTRUCTIONS_PER_IMPLIC_TABLE_ENTRY_ENTRY) {
                        len++;
                        codes_in_current = 1;
                    } else {
                        codes_in_current++;
                    }
                    out[out_len] <<= INSTRUCTION_SIZE;
                    out[out_len] |= (gc_to_vv(0) << INSTRUCTION_POS_SIZE) | pos;
                    test_debug(printf("Adding instruction: %zu", (gc_to_vv(1) << INSTRUCTION_POS_SIZE) | pos));
                }
            } else {
                // do nothing
            }
        }
        test_debug(dec_debug_depth());
        return out;
    }

};


// the full implication state for each clause func
static std::vector<ClauseFuncImplicData> clause_func_implic_datas;

ImplicTableResult* get_implication_pointer_for_clause_func(ClauseFunc* func) {
    return clause_func_implic_datas[func->number].implication_table.get();
}

void init_clause_implication_tr(Clause& clause) {
    ImplicTableResult* base_pointer = get_implication_pointer_for_clause_func(clause.func);
    clause.implication_pointer = base_pointer;
    for (size_t i = 0; i < clause.var_count; i++) {
        clause.implication_pointer += clause.vars[i]->value * POWERS_OF_3[i];
    }
    debug(4, printf("Implication transition for clause %zu: %ti\n", clause.number, clause.implication_pointer - base_pointer));
}

void init_implications() {
    clause_func_implic_datas.clear();
    for (size_t i = 0; i < graph->func_count; i++) {
        ClauseFunc& func = *graph->funcs[i];
        if (func.type != ClauseFunc::Type::LOOKUP_TABLE) {
            error("VLS backend does not work with non-lookup-table clause funcs");
        }
        ClauseFuncImplicData data = ClauseFuncImplicData(func, func.var_count);
        clause_func_implic_datas.push_back(std::move(data));
    }
    for (size_t i = 0; i < graph->clause_count; i++) {
        init_clause_implication_tr(*graph->clauses[i]);
    }
}


// returns false if contradiction, true if no contradiction
// value parameter shouldn't be VV_UNKNOWN
bool set_variable(Variable& var, VarValue value) {
    if (var.is_known()) {
        // unexpected_error("Setting known cell");
        return var.value == value;
    }
    debug(4, printf("Setting variable %zu: value = %i, prev_value = %i\n", var.number, value, var.value));
    var.value = value;
    if (value == 1) {
        for (size_t i = 0; i < var.use_count; i++) {
            VarUse& data = var.uses[i];
            data.clause->implication_pointer += data.change;
        }
    } else {
        for (size_t i = 0; i < var.use_count; i++) {
            VarUse& data = var.uses[i];
            data.clause->implication_pointer += data.change * 2;
        }
    }
    search->set_unknown_vars++;
    return true;
}

// returns false if contradiction, true if no contradiction
void unset_variable(Variable& var) {
    if (var.value == VV_UNKNOWN) {
        return;
    }
    debug(4, printf("Unsetting variable %zu: prev_value = %i\n", var.number, var.value));
    if (var.value == 1) {
        for (size_t i = 0; i < var.use_count; i++) {
            VarUse& data = var.uses[i];
            data.clause->implication_pointer -= data.change;
        }
    } else {
        for (size_t i = 0; i < var.use_count; i++) {
            VarUse& data = var.uses[i];
            data.clause->implication_pointer -= data.change * 2;
        }
    }
    var.value = VV_UNKNOWN;
    search->set_unknown_vars--;
}

// returns false if contradiction, true if no contradiction
bool set_variable_and_propagate(Variable& var, VarValue value, bool is_explicit);

// returns false if contradiction, true if no contradiction
inline bool check_clause_implications(Clause& clause) {
    ImplicTableResult full_code = *clause.implication_pointer;
    debug(4,
        printf("Implication for clause %zu: transition = %ti, code = ", clause.number, clause.implication_pointer - get_implication_pointer_for_clause_func(clause.func));
        for (size_t i = 0; i < full_code.size(); i++) {
            real_printf("%" PRIu64, full_code[i]);
            if (i != full_code.size() - 1) {
                real_printf(", ");
            }
        }
        real_printf("\n");
    );
    if (full_code[0] == 1) {
        debug(3, printf("Contradiction in check_implications\n"));
        return false;
    }
    for (size_t i = 0; i < full_code.size(); i++) {
        uint64_t code = full_code[i];
        while (code != 0) {
            int instruction = code & INSTRUCTION_BIT_MASK;
            int cell_pos = instruction & INSTRUCTION_POS_BIT_MASK;
            Variable& var = *clause.vars[cell_pos];
            VarValue value = (VarValue)(instruction >> INSTRUCTION_POS_SIZE);
            if (!set_variable_and_propagate(var, value, false)) {
                return false;
            }
            code >>= INSTRUCTION_SIZE;
        }
    }
    return true;
}

// returns false if contradiction, true if no contradiction
inline bool check_cell_implications(Variable& var) {
    debug(4, printf("Checking implications for variable %zu\n", var.number));
    for (size_t i = 0; i < var.use_count; i++) {
        if (!check_clause_implications(*var.uses[i].clause)) {
            return false;
        }
    }
    return true;
}

// set a cell in the search state, propagating checks
// returns false if contradiction, true if no contradiction
bool set_variable_and_propagate(Variable& var, VarValue value, bool is_explicit) {
    debug(3, printf("Setting variable %zu and propagating: value = %i\n", var.number, value));
    if (!set_variable_and_push(var, value, is_explicit)) {
        return false;
    }
    return check_cell_implications(var);
}


}
