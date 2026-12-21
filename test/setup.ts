// esbuild starts its service process in the working directory it was first imported from. Tests run
// from temporary block folders that are deleted afterwards, so load it here from the package root
import "esbuild";
