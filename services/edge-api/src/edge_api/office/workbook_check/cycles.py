from __future__ import annotations

from collections.abc import Hashable, Iterable, Mapping


class CycleFinder[Node: Hashable]:
    """Finds each group of nodes that lead back to themselves (Tarjan), without recursion."""

    def __init__(self, links: Mapping[Node, Iterable[Node]]) -> None:
        self._links = links
        self._number: dict[Node, int] = {}
        self._lowest: dict[Node, int] = {}
        self._open: list[Node] = []
        self._is_open: set[Node] = set()

    def find(self) -> list[list[Node]]:
        cycles: list[list[Node]] = []
        for start in self._links:
            if start not in self._number:
                cycles.extend(self._walk(start))
        return cycles

    def _enter(self, node: Node) -> None:
        self._number[node] = self._lowest[node] = len(self._number)
        self._open.append(node)
        self._is_open.add(node)

    def _walk(self, start: Node) -> Iterable[list[Node]]:
        self._enter(start)
        path = [(start, iter(self._links.get(start, ())))]
        while path:
            node, rest = path[-1]
            for other in rest:
                if other not in self._number:
                    self._enter(other)
                    path.append((other, iter(self._links.get(other, ()))))
                    break
                if other in self._is_open:
                    self._lowest[node] = min(self._lowest[node], self._number[other])
            else:
                path.pop()
                if self._lowest[node] == self._number[node]:
                    group = self._close(node)
                    if len(group) > 1 or node in self._links.get(node, ()):
                        yield group
                if path:
                    parent = path[-1][0]
                    self._lowest[parent] = min(self._lowest[parent], self._lowest[node])

    def _close(self, first: Node) -> list[Node]:
        """Take the nodes from `first` on: they form one group."""
        group: list[Node] = []
        while not group or group[-1] != first:
            node = self._open.pop()
            self._is_open.remove(node)
            group.append(node)
        return group
