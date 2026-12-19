FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src

COPY OddArena.csproj ./
RUN dotnet restore

COPY *.cs ./
COPY wwwroot/ ./wwwroot/

RUN dotnet publish -c Release -o /out --no-restore
RUN dotnet /out/OddArena.dll --self-test

FROM mcr.microsoft.com/dotnet/aspnet:8.0
WORKDIR /app

COPY --from=build /out .

ENV PORT=10000
EXPOSE 10000

ENTRYPOINT ["dotnet", "OddArena.dll"]
