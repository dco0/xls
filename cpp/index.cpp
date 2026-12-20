
#include <errno.h>
#include <string.h>
#include <stdio.h>
#include <cstdlib>

#include "base/params.cpp" // IWYU pragma: keep
#include "base/base.cpp"
#include "base/grid.cpp"
#include "base/ulp.cpp"
#include "base/search.cpp"
#include "vls/base.cpp"
#include "vls/implications.cpp"
#include "vls/search.cpp"
#include "vls/preprocess.cpp"


void run_search(Search& search) {
    Options& options = search.options;
    search.branches = 0;
    search.solutions_found = 0;
    search.reset_unknown_var_counts();
    double time = get_time();
    search.start_time = time;
    search.last_progress_shown_time = time;
    search.last_max_partial_shown_time = time;
    if (options.backend == Options::Backend::VLS) {
        vls::run_search();
    } else if (options.backend == Options::Backend::CNF) {
        error("CNF searching is not supported yet");
    } else {
        error("No backend provided");
    }
    search.print_max_partial_at_end();
}

int main(int argc, [[maybe_unused]] char** argv) {
    calibrate_time();
    std::atexit(Grid::destroy);
    // mark as static so destructor is called on exit()
    static Graph graph;
    static Search search = Search(&graph);
    ULP& ulp = search.ulp;
    errno = 0;
    #if IN_BROWSER
        if (argc != 1) {
            error("Expected exactly 0 command line arguments");
        }
        static char* search_file = const_cast<char*>(SEARCH_FILE_GOES_HERE);
        ULPParser parser = ULPParser(ulp, search_file);
    #else
        if (argc != 2) {
            error("Expected exactly 1 command line argument");
        }
        FILE* file = fopen(argv[1], "r");
        if (file == NULL) {
            error("Cannot read search file: %s", strerror(errno));
        }
        fseek(file, 0, SEEK_END);
        long size = ftell(file);
        if (size < 0) {
            error("Cannot read search file: %s", strerror(errno));
        }
        rewind(file);
        char* file_text = safe_malloc<char>(size);
        size_t bytes_read = fread(file_text, 1, size, file);
        if (bytes_read != (size_t)size) {
            fclose(file);
            safe_free(file_text);
            error("Cannot read search file: %s", strerror(errno));
        }
        ULPParser parser = ULPParser(ulp, file_text);
    #endif
    parser.parse();
    fclose(file);
    printf("Loaded search: %zu variables, %zu clauses\n", graph.var_count - graph.max_states, graph.clause_count);
    debug(1, search.print_grid(stdout));
    search.reset_unknown_var_counts();
    if (ulp.graph->max_states == 2) {
        vls::load_search(search);
        vls::init_implications();
        auto preprocess_data = vls::preprocess();
        if (preprocess_data.solved) {
            return 0;
        }
        printf("Preprocessing complete in %zu iterations: %zu variables, %zu clauses\n", preprocess_data.iterations, graph.var_count - graph.max_states, graph.clause_count);
    } else {
        printf("Did not run preprocessor because there are more than 2 states\n");
    }
    debug(1, search.print_grid(stdout));
    run_search(search);
    return 0;
}
