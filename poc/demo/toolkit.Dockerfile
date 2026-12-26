# Recipe for the Windows programs (agbcc, as, objdump, cpp). Run once by whoever
# publishes the toolkit, e.g. in CI. Contributors never need Docker.
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential git ca-certificates binutils-arm-none-eabi python3 && rm -rf /var/lib/apt/lists/*
RUN git clone -q -b new_newlib_pret https://github.com/jiangzhengwenjz/agbcc /opt/agbcc-src \
 && cd /opt/agbcc-src && git rev-parse HEAD > /opt/agbcc-commit && ./build.sh >/tmp/build.log 2>&1 \
 || (tail -40 /tmp/build.log; false)
RUN mkdir -p /opt/proj && cd /opt/agbcc-src && ./install.sh /opt/proj && mv /opt/proj/tools/agbcc /opt/agbcc
WORKDIR /opt
RUN apt-get update && apt-get install -y --no-install-recommends gcc-mingw-w64-i686 curl xz-utils make && rm -rf /var/lib/apt/lists/*
RUN mkdir /out && cd /opt/agbcc-src/gcc && rm -f *.o && make -s normal >/tmp/n.log 2>&1 \
 && srcs=$(make -s --eval 'p:;@echo $(SRCS) rtl.c bitmap.c obstack.c rtlanal.c print-rtl.c' p) \
 && i686-w64-mingw32-gcc -O1 -fno-strict-aliasing -std=gnu11 -Wno-error=incompatible-pointer-types -I. $srcs -static -s -o /out/agbcc.exe 2>/tmp/w.log \
 || (grep -m20 -i error /tmp/w.log /tmp/n.log; false)
RUN cd /tmp && curl -sSfLO https://ftp.gnu.org/gnu/binutils/binutils-2.40.tar.xz \
 && sha256sum binutils-2.40.tar.xz > /out/SOURCES.txt && tar xf binutils-2.40.tar.xz && mkdir bu && cd bu \
 && ../binutils-2.40/configure --host=i686-w64-mingw32 --target=arm-none-eabi --disable-nls --disable-werror --disable-plugins LDFLAGS=-static >/tmp/c.log 2>&1 \
 && make -j8 all-gas all-binutils MAKEINFO=true >/tmp/b.log 2>&1 || (grep -m20 -i error /tmp/b.log; tail -20 /tmp/c.log; false)
RUN cp /tmp/bu/gas/as-new.exe /out/as.exe && cp /tmp/bu/binutils/objdump.exe /out/objdump.exe && i686-w64-mingw32-strip /out/as.exe /out/objdump.exe
RUN git clone -q https://github.com/TinyCC/tinycc /tmp/tcc && cd /tmp/tcc && echo "tinycc $(git rev-parse HEAD)" >> /out/SOURCES.txt \
 && ./configure --cross-prefix=i686-w64-mingw32- --targetos=WIN32 --cpu=i386 --extra-ldflags=-static >/tmp/t.log 2>&1 && gcc -DC2STR conftest.c -o c2str.exe && ./c2str.exe include/tccdefs.h tccdefs_.h && i686-w64-mingw32-gcc -O2 -static -s -DONE_SOURCE=1 -DTCC_TARGET_I386 -DTCC_TARGET_PE -I. tcc.c -o /out/cpp.exe >>/tmp/t.log 2>&1 || (tail -30 /tmp/t.log; false) 2>&1
RUN echo "agbcc jiangzhengwenjz/agbcc $(cat /opt/agbcc-commit)" >> /out/SOURCES.txt
